import {
  applicationRequest,
  ensureApplicationToken,
  normalizeObject
} from '@/utils/system-applications/client'
import { getApiUrl } from '@/utils/runtime-config'

const prefix = '/api/EdgeGateway/tcl-iot'
export const tclConfigurationExportUrl = () => getApiUrl(`${prefix}/configuration-export`)
export interface TclConnection {
  id: number
  name: string
  enabled: boolean
  version: number
  hasToken: boolean
  authStatus: string
  autoRenew: boolean
  loginUser?: string
  hasPassword: boolean
  refreshIntervalMinutes: number
  nextRefreshAtUtc?: string
  lastRefreshAtUtc?: string
  refreshStatus?: string
  refreshError?: string
}
export interface TclDevice {
  id: number
  version: number
  connectionId: number
  name: string
  tenantMark: string
  modelMark: string
  deviceMark: string
  platformDeviceId: string
  pollIntervalSeconds: number
  enabled: boolean
  lastSuccessAtUtc?: string
  lastAttemptAtUtc?: string
  lastError?: string
  failureCount: number
  lastCatalogAtUtc?: string
  catalogError?: string
}
export interface TclParameter {
  paramMark: string
  displayName: string
  valueType: string
  enabled: boolean
  missing?: boolean
}
export interface CatalogChange {
  id: number
  atUtc: string
  added: string
  removed: string
  restored: string
}
export interface TclSnapshot {
  id: number
  fetchedAtUtc: string
  payloadJson: string
  issuesJson: string
}
export const tclConnections = () => applicationRequest<TclConnection[]>(`${prefix}/connections`)
export const saveTclConnection = (data: {
  id: number
  version: number
  name: string
  enabled: boolean
  token: string
  autoRenew: boolean
  loginUser: string
  loginPassword: string
  refreshIntervalMinutes: number
}) => applicationRequest<number>(`${prefix}/connections`, data)
export const refreshTclConnection = (id: number) =>
  applicationRequest(`${prefix}/connections/${id}/refresh`, {})
export const tclDevices = (page: number, keyword: string) =>
  applicationRequest<{ records: TclDevice[]; total: number }>(
    `${prefix}/devices?page=${page}&keyword=${encodeURIComponent(keyword)}`
  )
export const saveTclDevice = (device: TclDevice) =>
  applicationRequest<number>(`${prefix}/devices`, device)
export const tclParameters = (id: number) =>
  applicationRequest<{ version: number; parameters: TclParameter[] }>(
    `${prefix}/devices/${id}/parameters`
  )
export const queueTclCatalog = (ids: number[]) =>
  applicationRequest<number>(`${prefix}/devices/sync-batch`, ids)
export const tclCatalogChanges = (id: number) =>
  applicationRequest<CatalogChange[]>(`${prefix}/devices/${id}/catalog-changes`)
export const syncTclParameters = (id: number) =>
  applicationRequest<TclParameter[]>(`${prefix}/devices/${id}/sync`, {})
export const saveTclParameters = (id: number, version: number, parameters: TclParameter[]) =>
  applicationRequest(`${prefix}/devices/${id}/parameters`, { version, parameters })
export const pollTclDevice = (id: number) => applicationRequest(`${prefix}/devices/${id}/poll`, {})
export const tclRecent = (id: number) =>
  applicationRequest<TclSnapshot[]>(`${prefix}/devices/${id}/recent`)

export interface TclImportResult {
  confirmation: string
  newConnections: string[]
  reusedConnections: string[]
  added: number
  skipped: number
  parameters: number
  scheduled: number
}
export async function importTclConfiguration(
  file: File,
  accessToken: string,
  confirmation?: string
) {
  const body = new FormData()
  body.append('file', file)
  const token = await ensureApplicationToken(accessToken)
  const query = confirmation ? '?confirmation=' + encodeURIComponent(confirmation) : ''
  const response = await fetch(getApiUrl(prefix + '/configuration-import' + query), {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + token.replace(/^Bearer\s+/i, '') },
    body
  })
  const payload = await response.json().catch(() => ({}))
  if (!response.ok || payload.code !== 200)
    throw new Error(payload.msg || '导入失败，请检查文件和登录状态后重试')
  return normalizeObject<TclImportResult>(payload.data)
}
