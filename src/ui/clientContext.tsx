import { createContext, useContext } from "react";
import type { IpcApi } from "../core/ipc/contracts";
import { createClient } from "./client";

/** The one client the whole window shares. Without a provider it reports "unavailable" instead of throwing. */
export const ClientContext = createContext<IpcApi>(createClient(undefined));

export function useClient(): IpcApi {
  return useContext(ClientContext);
}
