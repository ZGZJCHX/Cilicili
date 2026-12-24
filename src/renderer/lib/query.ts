import { QueryClient } from '@tanstack/react-query'
import { ApiError } from './api'
export const queryClient = new QueryClient({
  defaultOptions: { queries: { staleTime: 60e3, gcTime: 30 * 60e3, refetchOnWindowFocus: false, retry: (n, e) => n < 2 && !(e instanceof ApiError && e.code !== 0) } },
})
