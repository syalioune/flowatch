# Advanced server-side filters

The **Process Instances** (`/instances`) and **Tasks** (`/tasks`) screens filter, paginate and sort
entirely on the Flowable engine. The UI builds a typed JSON body and sends it via
`POST` to the Flowable REST query resources. Every request goes through the central
`request()` funnel in [src/api.ts](../src/api.ts), so auth headers, the optional API-key
header, tenant handling and the API Inspector apply unchanged.

| Screen / status                          | Endpoint                                   |
| ---------------------------------------- | ------------------------------------------ |
| Instances: Running / Active / Suspended  | `POST /query/process-instances`            |
| Instances: Completed / All               | `POST /query/historic-process-instances`   |
| Tasks: Open / Active / Suspended         | `POST /query/tasks`                        |
| Tasks: Completed / All                   | `POST /query/historic-task-instances`      |

## Code map

| Path | Role |
| ---- | ---- |
| [src/lib/filters/query-builders.ts](../src/lib/filters/query-builders.ts) | Pure, typed builders: filter state + paging/sort + engine capabilities → request body **or** a list of blocking issues |
| [src/lib/filters/variables.ts](../src/lib/filters/variables.ts) | Variable condition model, type coercion (int/long/double/boolean/date), operator matrix |
| [src/lib/filters/engine-capabilities.ts](../src/lib/filters/engine-capabilities.ts) | Engine version → feature flags (cached per base URL via `/management/engine`) |
| [src/lib/filters/filter-store.ts](../src/lib/filters/filter-store.ts) | In-memory draft/applied filter sessions, keyed by connection + tenant + screen |
| [src/lib/filters/list-search.ts](../src/lib/filters/list-search.ts) | URL search schema for `page` / `size` / `sort` / `order` + remembered list view |
| [src/components/filters/](../src/components/filters/) | Reusable panel, field, range, chip, variable builder, definition selector, pager |

## Behaviour

- **Draft vs. applied.** Typing edits a draft only; nothing is requested until **Apply** (or
  Enter inside the panel). **Reset** clears draft + applied. Applying or removing a chip resets to page 1.
- **Superseded requests are aborted.** The TanStack loader's `AbortSignal` is forwarded to the HTTP request.
- **Nothing is dropped silently.** If a filter cannot be expressed for the connected engine
  or the selected endpoint, the builder returns an issue. Apply is disabled, the issue list
  is shown, and the loader refuses to send a request (`FilterValidationError`).
  Unsupported fields, operators and sort keys are rendered disabled with a reason.
- **Variables.** Each row has scope (process / task), name, operator, type and value. Rows are
  AND-combined. Untouched empty rows are ignored; a partially filled row is an error.
  Values are coerced to the JSON type the Flowable converter expects (numbers for
  integer/long/double, a boolean for boolean, an ISO-8601 string for date).
- **Wildcards.** A `%` in a text field switches to the matching `…Like` property where Flowable has one.
- **Dates.** Date inputs are local time and sent as UTC ISO-8601.
- **Tenant.** An explicit Tenant ID filter wins. Otherwise the connection's tenant is sent;
  if neither is set, the property is omitted.
- **Persistence.** `page`/`size`/`sort`/`order` live in the URL and in a remembered in-memory
  view (detail → back restores them). **Filter values (including variable values) are kept
  only in memory.** They are never written to the URL, browser history, `localStorage` or
  `sessionStorage`. Switching or editing the connection, or changing the tenant, isolates
  or clears the filter sessions. A full page reload starts with empty filters.

## Compatibility matrix (verified against Flowable REST sources)

`6.7.3-SNAPSHOT` has no tag; it is treated as `6.7.2`. Unknown or unreachable versions fall back to the
conservative 6.7 feature set.

| Feature | 6.7.x | 7.0.0 | 7.0.1 | 7.1.0+ / 7.2 |
| ------- | :---: | :---: | :---: | :---: |
| Instance ID, business key (+Like), definition id/key, name (+Like), startedBy, tenant, start dates, status | ✅ | ✅ | ✅ | ✅ |
| End dates (historic only) | ✅ | ✅ | ✅ | ✅ |
| Process variables (runtime + historic) | ✅ | ✅ | ✅ | ✅ |
| Definition **key/name wildcards** on process instances (`processDefinitionKeyLike`, `processDefinitionNameLike`) | ❌ | ❌ | ❌ | ✅ |
| Runtime instance sort by `businessKey` | ❌ | ❌ | ❌ | ✅ |
| Runtime task filter **Task ID** (`taskId`) | ❌ | ❌ | ✅ | ✅ |
| Historic task filter Task ID (`taskId`) | ✅ | ✅ | ✅ | ✅ |
| Runtime task sort by `assignee` / `owner` | ❌ | ✅ | ✅ | ✅ |
| Task / process variables on tasks (runtime + historic) | ✅ | ✅ | ✅ | ✅ |
| Operator `notEqualsIgnoreCase` on **historic process** variables | ❌ | ❌ | ❌ | ❌ |
| `candidateUser` / Unassigned on **historic** tasks | ❌ | ❌ | ❌ | ❌ |

Operators: `equals`, `notEquals`, `equalsIgnoreCase`, `notEqualsIgnoreCase`, `like`, `likeIgnoreCase`
(string only), plus `greaterThan`, `greaterThanOrEquals`, `lessThan`, `lessThanOrEquals` (numbers, dates and strings).
Booleans support `equals` / `notEquals` only.

## Example requests (generated by the builders)

Running instances, with definition key, business key and an integer variable:

```http
POST /flowable-rest/service/query/process-instances
{"start":0,"size":50,"sort":"startTime","order":"desc",
 "processBusinessKey":"123456","processDefinitionKey":"transportProcess",
 "variables":[{"name":"companyId","operation":"equals","value":34,"type":"integer"}]}
```

Completed instances, page 2 of 25, business-key wildcard, January 2026 (Europe/Rome), three variables:

```http
POST /flowable-rest/service/query/historic-process-instances
{"start":25,"size":25,"sort":"endTime","order":"desc",
 "processBusinessKeyLike":"%12345%",
 "startedAfter":"2025-12-31T23:00:00.000Z","finishedBefore":"2026-01-31T22:59:00.000Z",
 "finished":true,
 "variables":[
  {"name":"orderNumber","operation":"like","value":"%12345%","type":"string"},
  {"name":"amount","operation":"greaterThan","value":1000,"type":"double"},
  {"name":"approved","operation":"equals","value":false,"type":"boolean"}]}
```

Open tasks assigned to me in one process instance, filtered by a process variable and a task variable:

```http
POST /flowable-rest/service/query/tasks
{"start":0,"size":50,"sort":"priority","order":"asc",
 "processInstanceId":"4711","assignee":"kermit",
 "processInstanceVariables":[{"name":"customerCode","operation":"equals","value":"GRUBER","type":"string"}],
 "taskVariables":[{"name":"approved","operation":"equals","value":true,"type":"boolean"}]}
```

Completed tasks, by candidate group and minimum priority. The `0` value is preserved:

```http
POST /flowable-rest/service/query/historic-task-instances
{"start":0,"size":50,"sort":"startTime","order":"desc",
 "processDefinitionKey":"transportProcess","taskCandidateGroup":"dispatch","taskMinPriority":50,
 "finished":true,
 "processVariables":[{"name":"companyId","operation":"equals","value":0,"type":"integer"}]}
```

On a 6.7.x engine, filtering open tasks by Task ID sends **no request**. Instead it shows:
`Task ID requires Flowable 7.0.1 or newer (connected engine: 6.7.3-SNAPSHOT).`

## Known limitations

- Variable conditions are AND-only (Flowable's query DTOs offer no OR between them).
- `long` values beyond ±2^53 lose precision (JSON number in the browser) and are rejected.
- Empty-string variable values are not supported; a value is always required.
- End-date filters only work on historic queries (Completed / All).
- The definition selector loads up to 500 process definitions (per tenant).
- The "current activity" column on running instances uses one bounded query
  (`/history/historic-activity-instances`, 500 unfinished activities) and may be incomplete for very large backlogs.
- Completed tasks have no runtime detail page; clicking one opens its process instance instead.
- Filters are deliberately lost on a full page reload, because they are kept in memory only.
