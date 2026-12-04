import { useCallback, useEffect, useState } from 'react'

const HTTP_METHODS = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE'])

function isFetchInitObject(val: unknown): val is { method: string; body?: BodyInit | null; headers?: HeadersInit } {
  if (!val || typeof val !== 'object' || Array.isArray(val)) return false
  const obj = val as Record<string, unknown>
  if (typeof obj.method !== 'string' || !HTTP_METHODS.has(obj.method.toUpperCase())) return false
  const allowedKeys = new Set(['method', 'body', 'headers', 'cache', 'credentials', 'signal'])
  return Object.keys(obj).every(k => allowedKeys.has(k))
}

export async function campusFetch<T = any>(url: string, data?: unknown, method = 'POST'): Promise<T> {
  let init: RequestInit
  if (data === undefined) {
    init = { cache: 'no-store', credentials: 'include' }
  } else if (isFetchInitObject(data)) {
    const verb = data.method.toUpperCase()
    const hasBody = data.body !== undefined && data.body !== null
    const body = hasBody
      ? typeof data.body === 'string'
        ? data.body
        : JSON.stringify(data.body)
      : verb !== 'GET' && verb !== 'HEAD'
      ? '{}'
      : undefined
    init = {
      method: verb,
      cache: 'no-store',
      credentials: 'include',
      headers: {
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(data.headers || {}),
      },
      ...(body !== undefined ? { body } : {}),
    }
  } else {
    init = {
      method,
      cache: 'no-store',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    }
  }

  const response = await fetch(url, init)
  const text = await response.text()
  let result: any = {}
  if (text) {
    try {
      result = JSON.parse(text)
    } catch {
      if (!response.ok) throw new Error(`Request failed (${response.status})`)
      return text as unknown as T
    }
  }
  if (!response.ok) throw new Error(result?.error || `Request failed (${response.status})`)
  return result as T
}

export function useCampus<T>(url: string) {
  const [data, setData] = useState<T | null>(null)
  const [error, setError] = useState('')
  const [revision, revise] = useState(0)
  const reload = useCallback(() => revise(n => n + 1), [])

  useEffect(() => {
    if (!url) {
      setData(null)
      setError('')
      return
    }
    let current = true
    setError('')
    campusFetch<T>(url)
      .then(result => {
        if (current) setData(result)
      })
      .catch(e => {
        if (current) setError(e instanceof Error ? e.message : 'Request failed.')
      })
    return () => {
      current = false
    }
  }, [url, revision])

  return { data, error, reload }
}
