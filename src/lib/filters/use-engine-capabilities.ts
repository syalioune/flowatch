// SPDX-License-Identifier: Apache-2.0

import { api } from "../../api";
import { useApi } from "../useApi";
import {
  capabilitiesFor,
  type EngineCapabilities,
  loadEngineCapabilities,
} from "./engine-capabilities";

/** Capabilities of the connected engine (conservative baseline until known). */
export function useEngineCapabilities(): EngineCapabilities {
  const baseUrl = api.config().baseUrl;
  const { data } = useApi(loadEngineCapabilities, [baseUrl]);
  return data ?? capabilitiesFor(null);
}
