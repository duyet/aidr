import { useState } from "react"

function seriesSignature(data: unknown): string {
  return JSON.stringify(data) ?? ""
}

export function useRevision(data: unknown, token: number) {
  const signature = seriesSignature(data)
  const [prev, setPrev] = useState({ signature, token, revision: 0 })
  if (prev.signature !== signature || prev.token !== token) {
    const next = { signature, token, revision: prev.revision + 1 }
    setPrev(next)
    return next.revision
  }
  return prev.revision
}
