import { useEffect } from 'react'
import { watchQueue } from './queue'

export default function SpaceQueue() {
  useEffect(() => watchQueue(), [])
  return null
}
