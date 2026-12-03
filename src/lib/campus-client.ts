import { useCallback, useEffect, useState } from 'react'

export async function campusFetch<T = any>(url: string, data?: unknown, method = 'POST'): Promise<T> {
  const response = await fetch(url, data === undefined ? {cache:'no-store'} : {method,headers:{'Content-Type':'application/json'},body:JSON.stringify(data)})
  const result = await response.json()
  if (!response.ok) throw new Error(result.error || 'Request failed.')
  return result
}
export function useCampus<T>(url: string) {
  const [data,setData] = useState<T | null>(null)
  const [error,setError] = useState('')
  const [revision,revise] = useState(0)
  const reload = useCallback(() => revise(n=>n+1),[])
  useEffect(()=>{
    let current = true
    setError('')
    campusFetch<T>(url).then(result=>{if(current) setData(result)}).catch(e=>{if(current) setError(e.message)})
    return ()=>{current=false}
  },[url,revision])
  return {data,error,reload}
}
