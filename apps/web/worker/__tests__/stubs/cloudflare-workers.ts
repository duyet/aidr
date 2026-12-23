/** Stand-in for the runtime module, which does not exist in Node. */
export class DurableObject<E = unknown> {
  constructor(
    protected ctx: unknown,
    protected env: E
  ) {}
}
