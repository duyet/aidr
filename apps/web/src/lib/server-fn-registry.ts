import {
  isServerFnBasePath,
  isServerFnPath,
  serverFnIdOf,
} from "./server-fn-request";

type ServerFnResolver = (
  id: string,
  access: { origin: "client" }
) => Promise<unknown>;

let injectedResolver: ServerFnResolver | null | undefined;

function loadServerFnResolver(): Promise<ServerFnResolver | null> {
  if (injectedResolver !== undefined) return Promise.resolve(injectedResolver);
  return import("#tanstack-start-server-fn-resolver")
    .then((module) =>
      typeof module.getServerFnById === "function"
        ? (module.getServerFnById as ServerFnResolver)
        : null
    )
    .catch(() => null);
}

function isObjectPrototypeKey(id: string): boolean {
  return Object.hasOwn(Object.prototype, id);
}

export async function isRegisteredServerFnId(
  id: string
): Promise<boolean | null> {
  if (isObjectPrototypeKey(id)) return false;
  const resolver = await loadServerFnResolver();
  if (!resolver) return null;
  try {
    await resolver(id, { origin: "client" });
    return true;
  } catch {
    return false;
  }
}

export type ServerFnPathVerdict =
  | "ok"
  /** Structurally impossible id: no id, a nested path, or unsafe characters. */
  | "malformed"
  /** Well-shaped but absent from the resolver's manifest. */
  | "unknown"
  /** Not a transport path, or the registry could not answer. */
  | "unchecked";

export async function classifyServerFnPath(
  pathname: string
): Promise<ServerFnPathVerdict> {
  if (isServerFnBasePath(pathname)) return "malformed";
  if (!isServerFnPath(pathname)) return "unchecked";
  const id = serverFnIdOf(pathname);
  if (id === null) return "malformed";
  const registered = await isRegisteredServerFnId(id);
  if (registered === null) return "unchecked";
  return registered ? "ok" : "unknown";
}

function setServerFnResolverForTests(
  resolver: ServerFnResolver | null | undefined
): void {
  injectedResolver = resolver;
}

export { setServerFnResolverForTests as _setServerFnResolverForTests };
