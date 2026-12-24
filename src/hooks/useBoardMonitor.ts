import { onMounted, onBeforeUnmount, ref } from 'vue'
import { applicationRequest } from '@/utils/system-applications/client'

type Health = 'ok' | 'waiting' | 'error' | 'stale'
type Snapshot = { line: string; health: Health; editing?: boolean }

// 每次打开页面单独分配会话，只有远程重载才沿用上次的会话并回执。
export function useBoardMonitor(
  kind: 'process' | 'device',
  snapshot: () => Snapshot,
  beforeReload?: () => void
) {
  const key = 'board-refresh:' + kind
  const previous = sessionStorage.getItem(key)
  sessionStorage.removeItem(key)
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
  const id =
    previous?.split('/')[0] ||
    [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join(
      '-'
    )
  let ack = previous?.split('/')[1]
  const disconnected = ref(false)
  const currentTime = ref(Date.now())
  let stopped = false
  let timer: number | undefined
  let tick: number | undefined
  async function beat() {
    const controller = new AbortController()
    const timeout = window.setTimeout(() => controller.abort(), 10000)
    try {
      const state = snapshot()
      const reply = await applicationRequest<{ command?: string }>(
        '/api/board-monitor/heartbeat',
        { ...state, line: state.line.slice(0, 100), kind, id, ack },
        undefined,
        { signal: controller.signal }
      )
      disconnected.value = false
      ack = undefined
      if (!stopped && reply.command && !snapshot().editing) {
        beforeReload?.()
        sessionStorage.setItem(key, id + '/' + reply.command)
        window.location.reload()
      }
    } catch {
      disconnected.value = true
    } finally {
      window.clearTimeout(timeout)
      if (!stopped) timer = window.setTimeout(beat, 15000)
    }
  }
  onMounted(() => {
    tick = window.setInterval(() => (currentTime.value = Date.now()), 5000)
    void beat()
  })
  onBeforeUnmount(() => {
    stopped = true
    window.clearTimeout(timer)
    window.clearInterval(tick)
  })
  return { disconnected, currentTime, screenId: id.slice(0, 8) }
}
