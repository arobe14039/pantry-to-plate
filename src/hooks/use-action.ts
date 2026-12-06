import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

/** Wraps a server function in a mutation that refreshes app state afterwards. */
export function useAction<TIn, TOut>(fn: (opts: { data: TIn }) => Promise<TOut>, success?: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (data: TIn) => fn({ data }),
    onSuccess: () => {
      if (success) toast.success(success);
      return qc.invalidateQueries({ queryKey: ["state"] });
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Something went wrong"),
  });
}
