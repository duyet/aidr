declare module "#tanstack-start-server-fn-resolver" {
  export function getServerFnById(
    id: string,
    access: { origin: "client" | "server" }
  ): Promise<unknown>;
}
