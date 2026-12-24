<template>
  <div class="tcl-iot-panel" v-loading="loading">
    <el-alert
      type="info"
      :closable="false"
      title="按配置从 TCL 平台采集最新快照，卡片使用现有模型、设备和 /data/字段 路径。"
    >
      <p
        >需要平台管理员管理连接和凭证。快照的时间表示平台查询时间，设备在线与源端新鲜度待确认。本入口不生成小时产量事件或自动告警。</p
      >
    </el-alert>
    <el-dialog
      v-model="importVisible"
      title="导入 TCL IoT 配置"
      width="min(540px, 94vw)"
      :close-on-click-modal="false"
      :close-on-press-escape="!importing"
      :show-close="!importing"
      @closed="clearImport"
    >
      <template v-if="preview">
        <p>{{ importFile?.name }}</p>
        <el-descriptions :column="1" border>
          <el-descriptions-item label="新建连接（停用）">{{
            preview.newConnections.join('、') || '无'
          }}</el-descriptions-item>
          <el-descriptions-item label="复用本地连接">{{
            preview.reusedConnections.join('、') || '无'
          }}</el-descriptions-item>
          <el-descriptions-item label="新增设备"
            >{{ preview.added }} 台，共 {{ preview.parameters }} 个参数</el-descriptions-item
          >
          <el-descriptions-item label="跳过已有设备"
            >{{ preview.skipped }} 台，保留本地配置</el-descriptions-item
          >
          <el-descriptions-item label="加入定时采集"
            >{{ preview.scheduled }} 台</el-descriptions-item
          >
        </el-descriptions>
        <el-alert
          type="warning"
          :closable="false"
          title="按连接名称匹配。新连接需补充凭证并手动启用，自动更新令牌需另行设置。已有连接与设备不会被覆盖。"
        />
      </template>
      <template #footer>
        <el-button :disabled="importing" @click="importVisible = false">关闭</el-button>
        <el-button
          type="primary"
          :loading="importing"
          :disabled="!preview?.added && !preview?.newConnections.length"
          @click="confirmImport"
          >确认导入</el-button
        >
      </template>
    </el-dialog>
    <section>
      <div class="toolbar"
        ><h3>平台连接</h3><el-button type="primary" @click="editConnection()">新增连接</el-button>
        <el-button :icon="Upload" :loading="importing" @click="fileInput?.click()"
          >导入配置</el-button
        >
        <input ref="fileInput" hidden type="file" accept=".xlsx" @change="previewFile" />
        <el-tooltip content="导出所有连接、设备和参数，不含账号、密码、令牌和采集数据">
          <el-button :icon="Download" :loading="exporting" @click="exportConfiguration">
            导出全部配置
          </el-button>
        </el-tooltip></div
      >
      <el-table :data="connections" row-key="id">
        <el-table-column prop="name" label="连接名称" />
        <el-table-column label="认证状态"
          ><template #default="{ row }">{{ authLabel(row.authStatus) }}</template></el-table-column
        >
        <el-table-column label="启用"
          ><template #default="{ row }">{{ row.enabled ? '是' : '否' }}</template></el-table-column
        >
        <el-table-column label="凭证"
          ><template #default="{ row }">{{
            row.hasToken ? '已加密配置' : '未配置'
          }}</template></el-table-column
        >
        <el-table-column label="自动更新" min-width="220">
          <template #default="{ row }">
            <div>{{ row.autoRenew ? refreshLabel(row.refreshStatus) : '未开启' }}</div>
            <small v-if="row.lastRefreshAtUtc">最近（UTC）：{{ row.lastRefreshAtUtc }}</small>
            <div v-if="row.nextRefreshAtUtc"
              ><small>下次（UTC）：{{ row.nextRefreshAtUtc }}</small></div
            >
            <el-text v-if="row.refreshError" type="danger">{{ row.refreshError }}</el-text>
          </template>
        </el-table-column>
        <el-table-column label="操作" min-width="200"
          ><template #default="{ row }"
            ><el-button link type="primary" @click="editConnection(row as TclConnection)"
              >编辑 / 更新凭证</el-button
            ><el-button
              v-if="row.autoRenew"
              link
              type="primary"
              :disabled="
                !row.enabled || row.refreshStatus === 'Refreshing' || refreshingConnection !== 0
              "
              @click="renewConnection(row as TclConnection)"
              >立即更新</el-button
            ></template
          ></el-table-column
        >
      </el-table>
    </section>
    <section>
      <div class="toolbar"
        ><h3>采集设备</h3
        ><el-input
          v-model="keyword"
          placeholder="设备名 / 设备标识"
          clearable
          @keyup.enter="search"
        /><el-button @click="search">查询</el-button
        ><el-button :disabled="!batchIds.length" :loading="batchBusy" @click="batchSync"
          >批量同步参数（{{ batchIds.length }}）</el-button
        >
        <el-button type="primary" @click="editDevice()">新增设备</el-button></div
      >
      <p
        >新增设备自动同步参数。已启用设备每天北京时间 02:00
        检查目录变化，新字段默认采集，失效字段保留原配置。</p
      >
      <el-table ref="deviceTable" :data="devices" row-key="id" @selection-change="selectDevices">
        <el-table-column type="selection" reserve-selection :selectable="canSync" width="44" />
        <el-table-column label="设备" min-width="180"
          ><template #default="{ row }"
            ><strong>{{ row.name }}</strong
            ><div>{{ row.deviceMark }}</div
            ><small>{{ row.tenantMark }} / {{ row.modelMark }}</small></template
          ></el-table-column
        >
        <el-table-column label="采集配置" min-width="110"
          ><template #default="{ row }"
            >{{ row.enabled ? '已启用' : '已停用' }} · {{ row.pollIntervalSeconds }} 秒</template
          ></el-table-column
        >
        <el-table-column label="最近成功（UTC）" min-width="160"
          ><template #default="{ row }">{{
            row.lastSuccessAtUtc || '尚未采集'
          }}</template></el-table-column
        >
        <el-table-column label="采集状态" min-width="150"
          ><template #default="{ row }"
            ><el-text :type="row.lastError ? 'danger' : 'info'">{{
              row.lastError || (row.lastSuccessAtUtc ? '平台快照可读取' : '等待同步参数并试采')
            }}</el-text></template
          ></el-table-column
        >
        <el-table-column label="参数目录（UTC）" min-width="170">
          <template #default="{ row }">
            <el-text v-if="row.catalogError" type="warning"
              >{{ row.catalogError }}，稍后重试</el-text
            >
            <div>{{ row.lastCatalogAtUtc || '等待首次同步' }}</div>
            <el-button link type="primary" @click="openChanges(row as TclDevice)"
              >变更记录</el-button
            >
          </template>
        </el-table-column>
        <el-table-column label="操作" min-width="270"
          ><template #default="{ row }"
            ><el-button link @click="editDevice(row as TclDevice)">编辑</el-button
            ><el-button
              link
              type="primary"
              :loading="working === row.id"
              @click="openParameters(row as TclDevice)"
              >参数配置</el-button
            ><el-button
              link
              type="primary"
              :disabled="working !== 0"
              @click="collect(row as TclDevice)"
              >试采一次</el-button
            ><el-button link @click="openRecent(row as TclDevice)">最近五次</el-button></template
          ></el-table-column
        >
      </el-table>
      <el-pagination
        v-model:current-page="page"
        :page-size="30"
        :total="total"
        layout="total, prev, pager, next"
        @current-change="refresh"
      />
    </section>
    <el-dialog
      v-model="connectionVisible"
      title="TCL 平台连接"
      width="min(580px, 95vw)"
      append-to-body
      destroy-on-close
    >
      <el-form label-width="110px"
        ><el-form-item label="平台地址"
          ><el-input model-value="https://gz-iot.tcl.com" disabled /></el-form-item
        ><el-form-item label="连接名称" required
          ><el-input v-model="connection.name" maxlength="128" /></el-form-item
        ><el-form-item label="自动更新令牌">
          <el-switch v-model="connection.autoRenew" />
        </el-form-item>
        <template v-if="connection.autoRenew">
          <el-form-item label="平台账号" required>
            <el-input v-model="connection.loginUser" maxlength="128" autocomplete="off" />
          </el-form-item>
          <el-form-item label="平台密码" required>
            <el-input
              v-model="connection.loginPassword"
              type="password"
              show-password
              autocomplete="new-password"
              maxlength="1024"
              :placeholder="
                hasStoredPassword ? '留空保留已有密码，更换账号需重填' : '请输入平台登录密码'
              "
            />
          </el-form-item>
          <el-form-item label="更新间隔">
            <el-input-number v-model="connection.refreshIntervalMinutes" :min="15" :max="120" />
            <span>分钟（默认 90）</span>
          </el-form-item>
        </template>
        <el-form-item label="手动访问令牌"
          ><el-input
            v-model="connection.token"
            type="password"
            show-password
            autocomplete="new-password"
            :placeholder="
              connection.id ? '留空保留已有凭证' : '填写 ns_iot_access_token 对应值'
            " /></el-form-item
        ><el-form-item label="启用"><el-switch v-model="connection.enabled" /></el-form-item
      ></el-form>
      <el-alert
        type="warning"
        :closable="false"
        :title="
          connection.autoRenew
            ? '启用后按配置间隔登录更新，认证失效时提前更新。密码加密保存；遇验证码、MFA 或账号问题需人工处理。服务器需安装 Google Chrome 或 Microsoft Edge。'
            : '手动模式：令牌失效后需自行更新。开启自动更新并配置平台账号密码可自动恢复认证。'
        "
      />
      <template #footer
        ><el-button @click="connectionVisible = false">取消</el-button
        ><el-button type="primary" :loading="saving" @click="persistConnection"
          >保存</el-button
        ></template
      >
    </el-dialog>
    <el-dialog v-model="deviceVisible" title="采集设备" width="min(650px, 95vw)" append-to-body>
      <el-form label-width="120px"
        ><el-form-item label="平台连接" required
          ><el-select v-model="device.connectionId"
            ><el-option
              v-for="item in connections"
              :key="item.id"
              :label="item.name"
              :value="item.id" /></el-select></el-form-item
        ><el-form-item label="设备名称" required
          ><el-input v-model="device.name" maxlength="128" /></el-form-item
        ><el-form-item label="租户标识" required
          ><el-input
            v-model="device.tenantMark"
            :disabled="device.id > 0"
            maxlength="64" /></el-form-item
        ><el-form-item label="模型标识" required
          ><el-input
            v-model="device.modelMark"
            :disabled="device.id > 0"
            maxlength="64" /></el-form-item
        ><el-form-item label="设备标识" required
          ><el-input
            v-model="device.deviceMark"
            :disabled="device.id > 0"
            maxlength="128" /></el-form-item
        ><el-form-item label="平台设备 ID" required
          ><el-input
            v-model="device.platformDeviceId"
            :disabled="device.id > 0"
            maxlength="64" /></el-form-item
        ><el-form-item label="轮询间隔（秒）"
          ><el-input-number
            v-model="device.pollIntervalSeconds"
            :min="3"
            :max="3600" /></el-form-item
        ><el-form-item label="定时采集"
          ><el-switch v-model="device.enabled" :disabled="!device.id" /></el-form-item
      ></el-form>
      <el-alert
        type="info"
        :closable="false"
        title="首次保存后后台自动同步参数。请核对参数并试采，再编辑启用定时采集。默认每 180 秒采集一次。"
      />
      <template #footer
        ><el-button @click="deviceVisible = false">取消</el-button
        ><el-button type="primary" :loading="saving" @click="persistDevice"
          >保存</el-button
        ></template
      >
    </el-dialog>
    <el-dialog
      v-model="parametersVisible"
      :title="`${selected?.name || ''} · 参数配置`"
      width="min(980px, 96vw)"
      append-to-body
    >
      <div class="toolbar"
        ><el-button :loading="working !== 0" @click="syncParameters">同步平台参数</el-button
        ><el-button @click="selectFields(true)">全选有效参数</el-button
        ><el-button @click="selectFields(false)">全部取消</el-button
        ><span
          >已选 {{ parameters.filter((item) => item.enabled && !item.missing).length }} /
          {{ parameters.length }}，失效 {{ parameters.filter((item) => item.missing).length }}</span
        ></div
      >
      <el-alert
        type="info"
        :closable="false"
        title="类型根据平台元数据推断，可人工修正。布尔量的告警极性在现有卡片状态映射中确认，默认不自动告警。单位与精度在卡片字段中配置。"
      />
      <el-table :data="parameterRows" row-key="paramMark" max-height="480"
        ><el-table-column label="采集" width="65"
          ><template #default="{ row }"
            ><el-tag v-if="row.missing" type="warning">失效</el-tag>
            <el-checkbox
              v-else
              v-model="row.enabled"
              :aria-label="`采集 ${row.paramMark}`" /></template></el-table-column
        ><el-table-column prop="paramMark" label="参数标识" min-width="250" /><el-table-column
          label="显示名称"
          min-width="180"
          ><template #default="{ row }"
            ><el-input v-model="row.displayName" maxlength="128" /></template></el-table-column
        ><el-table-column label="值类型" width="150"
          ><template #default="{ row }"
            ><el-select v-model="row.valueType"
              ><el-option label="布尔" value="Boolean" /><el-option
                label="数值"
                value="Number" /><el-option label="时间" value="DateTime" /><el-option
                label="字符串"
                value="String" /><el-option label="对象" value="Object" /><el-option
                label="数组"
                value="Array" /></el-select></template></el-table-column
      ></el-table>
      <el-pagination
        v-model:current-page="parameterPage"
        :page-size="30"
        :total="parameters.length"
        layout="total, prev, pager, next"
      />
      <template #footer
        ><el-button @click="parametersVisible = false">关闭</el-button
        ><el-button type="primary" :loading="saving" @click="persistParameters"
          >保存参数</el-button
        ></template
      >
    </el-dialog>
    <el-dialog v-model="changesVisible" :title="changeTitle" width="min(780px,96vw)" append-to-body>
      <el-empty v-if="!changes.length" description="暂无参数变更" />
      <el-collapse v-else>
        <el-collapse-item v-for="item in changes" :key="item.id" :title="item.atUtc + ' UTC'">
          <p>新增 {{ changeList(item.added) }}</p
          ><p>失效 {{ changeList(item.removed) }}</p
          ><p>恢复 {{ changeList(item.restored) }}</p>
        </el-collapse-item>
      </el-collapse>
    </el-dialog>
    <el-dialog
      v-model="recentVisible"
      :title="`${selected?.name || ''} · 最近五次成功快照`"
      width="min(960px, 96vw)"
      append-to-body
    >
      <el-empty v-if="!recent.length" description="尚无成功快照，请先同步参数并试采" />
      <el-collapse v-else accordion
        ><el-collapse-item
          v-for="item in recent"
          :key="item.id"
          :name="item.id"
          :title="`${item.fetchedAtUtc} UTC`"
          ><p>字段质量问题：{{ item.issuesJson }}</p
          ><pre>{{ pretty(item.payloadJson) }}</pre>
        </el-collapse-item></el-collapse
      >
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
  import { computed, onBeforeUnmount, ref, watch } from 'vue'
  import { ElMessage } from 'element-plus'
  import { Download, Upload } from '@element-plus/icons-vue'
  import { useUserStore } from '@/store/modules/user'
  import { downloadResponseStream } from '@/utils/file/stream-download'
  import { ensureApplicationToken } from '@/utils/system-applications/client'
  import {
    importTclConfiguration,
    type TclImportResult,
    tclConfigurationExportUrl,
    tclConnections,
    saveTclConnection,
    refreshTclConnection,
    tclDevices,
    saveTclDevice,
    tclParameters,
    syncTclParameters,
    queueTclCatalog,
    tclCatalogChanges,
    type CatalogChange,
    saveTclParameters,
    pollTclDevice,
    tclRecent,
    type TclConnection,
    type TclDevice,
    type TclParameter,
    type TclSnapshot
  } from '@/api/tcl-iot'
  const props = defineProps<{ active: boolean }>()
  const userStore = useUserStore()
  const fileInput = ref<HTMLInputElement>()
  const importFile = ref<File>()
  const preview = ref<TclImportResult>()
  const importing = ref(false)
  const importVisible = ref(false)
  function clearImport() {
    preview.value = undefined
    importFile.value = undefined
  }
  async function previewFile(event: Event) {
    const input = event.target as HTMLInputElement
    const file = input.files?.[0]
    input.value = ''
    if (!file || importing.value) return
    if (!/\.xlsx$/i.test(file.name) || file.size > 10 * 1024 * 1024)
      return ElMessage.warning('请选择不超过 10 MB 的 .xlsx 配置文件')
    importing.value = true
    try {
      preview.value = await importTclConfiguration(file, userStore.accessToken)
      importFile.value = file
      importVisible.value = true
    } catch (error) {
      report(error)
    } finally {
      importing.value = false
    }
  }
  async function confirmImport() {
    if (!importFile.value || !preview.value || importing.value) return
    importing.value = true
    try {
      const result = await importTclConfiguration(
        importFile.value,
        userStore.accessToken,
        preview.value.confirmation
      )
      ElMessage.success(
        '导入成功，新增 ' + result.added + ' 台设备，跳过 ' + result.skipped + ' 台'
      )
      importVisible.value = false
      page.value = 1
      keyword.value = ''
      await refresh()
    } catch (error) {
      report(error)
    } finally {
      importing.value = false
    }
  }
  const exporting = ref(false)
  async function exportConfiguration() {
    if (exporting.value) return
    exporting.value = true
    try {
      const result = await downloadResponseStream({
        url: tclConfigurationExportUrl(),
        fileName: `TCL-IoT-配置-${new Date().toLocaleDateString('sv-SE')}.xlsx`,
        contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        accessToken: await ensureApplicationToken(userStore.accessToken),
        withCredentials: import.meta.env.VITE_WITH_CREDENTIALS === 'true'
      })
      if (result === 'completed') ElMessage.success('TCL IoT 配置已导出')
      if (result === 'started') ElMessage.success('TCL IoT 配置已开始下载')
    } catch (error) {
      report(error)
    } finally {
      exporting.value = false
    }
  }
  const connections = ref<TclConnection[]>([]),
    devices = ref<TclDevice[]>([])
  const loading = ref(false),
    saving = ref(false),
    working = ref(0)
  const page = ref(1),
    total = ref(0),
    keyword = ref('')
  const connectionVisible = ref(false),
    deviceVisible = ref(false),
    parametersVisible = ref(false),
    recentVisible = ref(false)
  const hasStoredPassword = ref(false),
    refreshingConnection = ref(0)
  const connection = ref({
    id: 0,
    version: 0,
    name: '',
    token: '',
    enabled: false,
    autoRenew: false,
    loginUser: '',
    loginPassword: '',
    refreshIntervalMinutes: 90
  })
  const blankDevice = (): TclDevice => ({
    id: 0,
    version: 0,
    connectionId: 0,
    name: '',
    tenantMark: '',
    modelMark: '',
    deviceMark: '',
    platformDeviceId: '',
    pollIntervalSeconds: 180,
    enabled: false,
    failureCount: 0
  })
  const device = ref<TclDevice>(blankDevice()),
    selected = ref<TclDevice>()
  const parameters = ref<TclParameter[]>([]),
    parameterVersion = ref(0),
    parameterPage = ref(1),
    recent = ref<TclSnapshot[]>([])
  const parameterRows = computed(() =>
    parameters.value.slice((parameterPage.value - 1) * 30, parameterPage.value * 30)
  )
  let timer: ReturnType<typeof setInterval> | undefined
  const authLabel = (status: string) =>
    ({ Valid: '验证通过', Expired: '认证失效', NotTested: '待验证' })[status] || status
  const refreshLabel = (status?: string) =>
    ({
      Pending: '等待更新',
      Refreshing: '正在更新',
      Success: '已更新',
      Retry: '等待重试',
      NeedsInteraction: '需要人工处理',
      NeedsCredentials: '请配置账号密码',
      Disabled: '未开启'
    })[status || ''] || '等待更新'
  const pretty = (value: string) => {
    try {
      return JSON.stringify(JSON.parse(value), null, 2)
    } catch {
      return value
    }
  }
  const report = (error: unknown) =>
    ElMessage.error(error instanceof Error ? error.message : '操作失败')
  async function refresh() {
    if (loading.value) return
    loading.value = true
    try {
      const [list, result] = await Promise.all([
        tclConnections(),
        tclDevices(page.value, keyword.value)
      ])
      connections.value = list
      devices.value = result.records
      total.value = result.total
    } catch (error) {
      report(error)
    } finally {
      loading.value = false
    }
  }
  function search() {
    deviceTable.value?.clearSelection()
    page.value = 1
    void refresh()
  }
  function editConnection(row?: TclConnection) {
    connection.value = {
      id: row?.id || 0,
      version: row?.version || 0,
      name: row?.name || '',
      token: '',
      enabled: row?.enabled || false,
      autoRenew: row?.autoRenew || false,
      loginUser: row?.loginUser || '',
      loginPassword: '',
      refreshIntervalMinutes: row?.refreshIntervalMinutes || 90
    }
    hasStoredPassword.value = row?.hasPassword || false
    connectionVisible.value = true
  }
  function editDevice(row?: TclDevice) {
    device.value = row
      ? { ...row }
      : { ...blankDevice(), connectionId: connections.value[0]?.id || 0 }
    deviceVisible.value = true
  }
  async function persistConnection() {
    saving.value = true
    try {
      await saveTclConnection(connection.value)
      connection.value.token = ''
      connection.value.loginPassword = ''
      connectionVisible.value = false
      await refresh()
      ElMessage.success('连接已保存')
    } catch (error) {
      report(error)
    } finally {
      saving.value = false
    }
  }
  async function renewConnection(row: TclConnection) {
    refreshingConnection.value = row.id
    try {
      await refreshTclConnection(row.id)
      ElMessage.success('已提交更新，后台完成后自动恢复采集，请留意更新状态')
      await refresh()
    } catch (error) {
      report(error)
    } finally {
      refreshingConnection.value = 0
    }
  }
  const batchIds = ref<number[]>([]),
    batchBusy = ref(false),
    deviceTable = ref<{ clearSelection: () => void }>()
  const changes = ref<CatalogChange[]>([]),
    changesVisible = ref(false),
    changeTitle = ref('')
  const canSync = (row: TclDevice) => row.enabled
  function selectDevices(rows: TclDevice[]) {
    batchIds.value = rows.map((row) => row.id)
  }
  function selectFields(value: boolean) {
    for (const item of parameters.value) if (!item.missing) item.enabled = value
  }
  function changeList(value: string) {
    return (JSON.parse(value) as string[]).join('、') || '无'
  }
  async function openChanges(row: TclDevice) {
    try {
      changes.value = await tclCatalogChanges(row.id)
      changeTitle.value = row.name + ' · 最近 30 次参数变更'
      changesVisible.value = true
    } catch (error) {
      report(error)
    }
  }
  async function batchSync() {
    batchBusy.value = true
    try {
      const count = await queueTclCatalog(batchIds.value)
      ElMessage.info(`已安排 ${count} 台设备同步，停用、认证失效或同步中的设备会跳过`)
      deviceTable.value?.clearSelection()
    } catch (error) {
      report(error)
    } finally {
      batchBusy.value = false
    }
  }
  async function persistDevice() {
    saving.value = true
    try {
      await saveTclDevice(device.value)
      deviceVisible.value = false
      await refresh()
      ElMessage.success(device.value.id ? '设备已保存' : '设备已保存，后台将自动同步参数')
    } catch (error) {
      report(error)
    } finally {
      saving.value = false
    }
  }
  async function openParameters(row: TclDevice) {
    working.value = row.id
    try {
      const result = await tclParameters(row.id)
      selected.value = row
      parameters.value = result.parameters
      parameterVersion.value = result.version
      parameterPage.value = 1
      parametersVisible.value = true
    } catch (error) {
      report(error)
    } finally {
      working.value = 0
    }
  }
  async function syncParameters() {
    if (!selected.value) return
    working.value = selected.value.id
    try {
      await syncTclParameters(selected.value.id)
      const result = await tclParameters(selected.value.id)
      parameters.value = result.parameters
      parameterVersion.value = result.version
      parameterPage.value = 1
      await refresh()
      ElMessage.success('参数已同步')
    } catch (error) {
      report(error)
    } finally {
      working.value = 0
    }
  }
  async function persistParameters() {
    if (!selected.value) return
    saving.value = true
    try {
      await saveTclParameters(selected.value.id, parameterVersion.value, parameters.value)
      parameterVersion.value++
      await refresh()
      ElMessage.success('参数已保存')
    } catch (error) {
      report(error)
    } finally {
      saving.value = false
    }
  }
  async function collect(row: TclDevice) {
    working.value = row.id
    try {
      await pollTclDevice(row.id)
      ElMessage.success('采集成功，可在现有卡片配置中选择该模型和设备')
    } catch (error) {
      report(error)
    } finally {
      working.value = 0
      await refresh()
    }
  }
  async function openRecent(row: TclDevice) {
    try {
      recent.value = await tclRecent(row.id)
      selected.value = row
      recentVisible.value = true
    } catch (error) {
      report(error)
    }
  }
  watch(connectionVisible, (visible) => {
    if (!visible) {
      connection.value.token = ''
      connection.value.loginPassword = ''
    }
  })
  watch(
    () => props.active,
    (active) => {
      clearInterval(timer)
      if (active) {
        void refresh()
        timer = setInterval(() => {
          if (!connectionVisible.value && !deviceVisible.value && !parametersVisible.value)
            void refresh()
        }, 15000)
      }
    },
    { immediate: true }
  )
  onBeforeUnmount(() => {
    clearInterval(timer)
    connection.value.token = ''
    connection.value.loginPassword = ''
  })
  defineExpose({ refresh })
</script>

<style scoped lang="scss">
  .tcl-iot-panel {
    display: grid;
    gap: 20px;
  }

  .toolbar {
    display: flex;
    flex-wrap: wrap;
    gap: 12px;
    align-items: center;
    margin-bottom: 14px;

    h3 {
      margin: 0;
    }

    .el-input {
      max-width: 240px;
    }
  }

  .el-pagination {
    margin-top: 15px;
  }

  pre {
    overflow-wrap: anywhere;
    white-space: pre-wrap;
  }
</style>
