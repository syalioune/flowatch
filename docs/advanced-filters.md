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
| [src/lib/filters/list-loader.ts](../src/lib/filters/list-loader.ts) | Runs the list loaders: restarts a query that is reloaded, aborts it when the page is left, ties results to their connection |
| [src/components/filters/](../src/components/filters/) | Reusable panel, status control, field, range, chip, variable builder, definition selector, pager |

## Behaviour

- **Draft vs. applied.** Typing edits a draft only; nothing is requested until **Apply** (or
  Enter inside the panel). **Reset** clears draft + applied. Applying, removing a chip or switching
  the status goes back to page 1.
- **Status control.** The filter bar switches between Running / Completed / All (Tasks: Open /
  Completed / All) in one click, without Apply. Only the status changes: the other applied filters
  are kept, and other unapplied edits stay pending. A sort the new status does not support is reset to
  the default, with a message. A status the applied filters cannot run with is
  blocked: choosing it sends nothing and shows the reason. Active and Suspended are in the panel's
  Status list only, and appear as a chip.
- **The last reload wins.** When a list is reloaded while it is still loading, the running query is
  cancelled and a new one is sent with the latest filters, sorting and connection. Leaving the page
  cancels the query. The cancellation covers the list `POST /query/*` call and, on `/instances`, the
  per-row activity calls. It does not reach the engine version check (`GET /management/engine`). The
  definition selector does not abort its requests either: it ignores stale results.
- **Connection switch.** The list is queried again on the new connection. Rows and errors of the
  previous connection are hidden as soon as the connection changes.
- **Nothing is dropped silently.** If a filter cannot be expressed for the connected engine
  or the selected endpoint, the builder returns an issue. Apply is disabled, the issue list
  is shown, and the loader refuses to send a request (`FilterValidationError`).
- **Disabled controls.** An empty text field the target endpoint or engine version does not support is
  disabled with the reason. If it holds a value (example: type Candidate user on open tasks, then
  select Status = Completed), it stays editable, shows the reason, is marked invalid and blocks Apply
  until the value is cleared. It is disabled once it is empty and has lost focus. Task ID on open
  tasks also depends on the engine version: it is unsupported while the version check is pending,
  after it fails, and on engines that do not support it. The instance End date range and the Assignee
  field locked by the "Mine" / "Unassigned" quick filter are disabled only while empty too.
  Variable operators the endpoint does not support, the task variable scope on process queries and
  unsupported sort keys are disabled options. Operators that do not fit the value type are not listed.
- **Variables.** Each row has scope (process / task), name, operator, type and value. Rows are
  AND-combined. A row counts as started once its name or value is non-empty; until then it is
  ignored, and changing only its scope, operator or type does not start it. Selecting type Boolean
  does, because it sets the value to `true`. A name made only of spaces counts as empty; a value made
  only of spaces does not. A started row that is incomplete or invalid is an error.
  A task-scoped row on a process query is an error even while empty.
  Values are coerced to the JSON type the Flowable converter expects (numbers for
  integer/long/double, a boolean for boolean, an ISO-8601 string for date).
- **Wildcards.** In a field that supports wildcards, a `%` switches to the matching `…Like` property.
  On 6.7.x and 7.0.x the definition key and name wildcards are blocked for process instances only; the
  same two work on tasks. In the other text fields (Task ID, process instance ID, definition ID,
  Started by, Candidate user, Candidate group, Tenant ID) `%` is not a wildcard: it is sent as part of
  a literal exact value.
- **Dates.** Date inputs are local time and sent as UTC ISO-8601.
- **Date equality.** `equals` / `notEquals` on a `date` variable compare the exact timestamp
  (seconds are sent as `:00`), and the panel says so. To match a whole day, use `≥` that day
  and `<` the next day. `notEquals` excludes only that timestamp, not the whole day.
- **Unassigned.** While the applied Tasks status is Completed or All, the "Unassigned" quick
  filter is disabled with a reason. A link that already carries `?assignee=unassigned` shows the
  blocking issue instead. The other way round, while "Unassigned" is active the status control blocks
  Completed and All.
- **Version check failure.** If `/management/engine` cannot be read (network, 401/403, 5xx) or returns no usable version,
  version-dependent filters stay unsupported (see "Disabled controls") and the message reports that the version could not be
  checked, with the underlying error. It does not claim a minimum version. The next list load
  retries and updates the filter panel too.
- **Tenant.** An explicit Tenant ID filter wins. Otherwise the connection's tenant is sent;
  if neither is set, the property is omitted.
- **Persistence.** `page`/`size`/`sort`/`order` live in the URL and in a remembered in-memory
  view (detail → back restores them). **Filter values (including variable values) are kept
  only in memory.** They are never written to the URL, browser history, `localStorage` or
  `sessionStorage`. Filters are kept separately per saved connection and tenant: switching either
  shows that context's own filters, and switching back restores the previous ones. Changing a
  connection's URL, service path, API key or credentials discards its filters, for all its tenants,
  so the values are not sent to the new target. For the active connection the change applies at once,
  like a connection switch, and an open list goes back to page 1. Changing only its label, tenant or DMN / CMMN / App
  path keeps them. A full page reload starts with empty filters.

## Compatibility matrix (verified against Flowable REST sources)

`6.7.3-SNAPSHOT` has no tag; it is treated as `6.7.2`. Unknown or unreachable versions fall back to the
conservative 6.7 feature set.

| Feature | 6.7.x | 7.0.0 | 7.0.1 | 7.1.0+ / 7.2 |
| ------- | :---: | :---: | :---: | :---: |
| Instance ID, business key (+Like), definition id/key, name (+Like), startedBy, tenant, start dates, status | ✅ | ✅ | ✅ | ✅ |
| End dates (historic only) | ✅ | ✅ | ✅ | ✅ |
| Task `*Like` wildcards (task name, task definition key, business key, definition key/name, assignee, owner), runtime + historic | ✅ | ✅ | ✅ | ✅ |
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
- The definition selector loads up to 500 process definitions (per tenant). Above that, typing
  searches the engine by name (case-insensitive) or key (case-sensitive), not by ID, with at most
  500 results for each of the two. In that mode `_` and `%` in the typed text act as SQL `LIKE`
  wildcards (any one character, any text), so `order_v1` can also list `orderXv1`.
- The "current activity" column sends one `/history/historic-activity-instances` request per
  running row of the current page (at most 100 activities each), because Flowable accepts a single
  `processInstanceId`. On large pages these calls fill the API Inspector log (60 entries).
- Completed tasks have no runtime detail page; clicking one opens its process instance instead.
- Filters are deliberately lost on a full page reload, because they are kept in memory only.
