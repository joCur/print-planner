import type { AppType } from "@print-planner/api";
import { hc } from "hono/client";

export const apiClient = hc<AppType>("/");
