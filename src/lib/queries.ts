import { queryOptions } from "@tanstack/react-query";
import { getState } from "./app.functions";

export const stateQuery = queryOptions({ queryKey: ["state"], queryFn: () => getState() });
