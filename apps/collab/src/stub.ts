/** The Durable Object of the document with this id. */
export function documentStub(env: Env, id: string) {
  return env.DOCUMENT.get(env.DOCUMENT.idFromName(id))
}
