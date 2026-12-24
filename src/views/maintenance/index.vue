<template>
  <main v-loading="busy" style="padding: 24px">
    <header class="bar"><h2>上位机运维</h2><el-button @click="load">刷新数据</el-button></header>
    <el-alert
      title="程序 StaticSealDetect · 支持维护窗口、分批放行和安装许可，实际安装需对接上位机更新器。"
      :closable="false"
    />
    <el-tabs v-model="tab">
      <el-tab-pane name="overview" label="运维总览">
        <div class="metrics">
          <el-card v-for="item in metrics" :key="item.label" shadow="never">
            <el-statistic :title="item.label" :value="item.value" />
          </el-card>
        </div>
        <p class="hint"
          >在线按刷新时最近 90 秒内收到心跳统计。失败和回滚按全部任务的终端执行记录统计。</p
        >
        <el-radio-group v-model="dimension">
          <el-radio-button value="currentVersion">按版本</el-radio-button>
          <el-radio-button value="processCode">按工序</el-radio-button>
          <el-radio-button value="productionStatus">按生产状态</el-radio-button>
        </el-radio-group>
        <el-table :data="distribution" empty-text="暂无终端，请先在终端管理中登记">
          <el-table-column label="分组"
            ><template #default="{ row }">{{ row.key || '未上报' }}</template></el-table-column
          >
          <el-table-column prop="total" label="终端数" />
          <el-table-column prop="online" label="在线" />
          <el-table-column prop="locked" label="锁定" />
          <el-table-column label="操作"
            ><template #default="{ row }">
              <el-button link type="primary" @click="inspect(row.key)">查看终端</el-button>
            </template></el-table-column
          >
        </el-table>
      </el-tab-pane>
      <el-tab-pane name="boards" label="看板监控">
        <p class="hint"
          >每 15 秒上报一次，超过 60
          秒未收到心跳视为离线。每个已打开的页面独立显示，服务重启后重新登记。</p
        >
        <el-alert v-if="boardError" :title="boardError" type="warning" :closable="false" />
        <el-table :data="boards" empty-text="暂无心跳，请打开工艺看板或设备卡片看板">
          <el-table-column label="页面编号"
            ><template #default="{ row }">{{ row.id.slice(0, 8) }}</template></el-table-column
          >
          <el-table-column label="看板"
            ><template #default="{ row }">{{
              row.kind === 'device' ? '设备卡片' : '工艺看板'
            }}</template></el-table-column
          >
          <el-table-column prop="line" label="线体" />
          <el-table-column label="页面"
            ><template #default="{ row }"
              ><el-tag :type="row.online ? 'success' : 'info'">{{
                row.online ? '在线' : '离线'
              }}</el-tag></template
            ></el-table-column
          >
          <el-table-column label="数据"
            ><template #default="{ row }"
              ><el-tag
                :type="row.online ? (row.health === 'ok' ? 'success' : 'warning') : 'info'"
                >{{ row.online ? healthLabels[row.health] : '未知' }}</el-tag
              ></template
            ></el-table-column
          >
          <el-table-column prop="seen" label="最近心跳 UTC" min-width="165" />
          <el-table-column prop="status" label="刷新结果" />
          <el-table-column label="操作" width="125"
            ><template #default="{ row }">
              <el-button
                link
                type="primary"
                :disabled="!!boardError || !row.online || row.editing || row.status === '等待响应'"
                @click="reloadBoard(row.id, row.line)"
                >{{ row.editing ? '编辑或加载中' : '远程刷新' }}</el-button
              >
            </template></el-table-column
          >
        </el-table>
      </el-tab-pane>
      <el-tab-pane name="terminals" label="终端管理">
        <el-tag v-if="group" closable @close="group = null">{{ group.key || '未上报' }}</el-tag>
        <el-button @click="terminalOpen = true">登记终端</el-button>

        <el-input v-model="line" placeholder="筛选线体" clearable style="width: 160px" />
        <el-input v-model="process" placeholder="筛选工序" clearable style="width: 160px" />
        <el-button @click="selectAll">选择全部筛选终端</el-button>
        <el-button @click="clearSelection">取消全选</el-button>
        <el-table
          ref="terminalTable"
          :data="filtered.slice((page - 1) * 30, page * 30)"
          row-key="id"
          @selection-change="selected = $event"
        >
          <el-table-column :selectable="eligible" type="selection" :reserve-selection="true" />
          <el-table-column prop="deviceId" label="终端编号" />
          <el-table-column prop="name" label="名称" />
          <el-table-column prop="lineCode" label="线体" />
          <el-table-column prop="processCode" label="工序" />
          <el-table-column prop="stationCode" label="工位" />
          <el-table-column prop="currentVersion" label="当前版本" />
          <el-table-column label="连接"
            ><template #default="{ row }"
              ><el-tag :type="online(row.lastHeartbeatUtc) ? 'success' : 'info'">{{
                online(row.lastHeartbeatUtc) ? '在线' : '离线'
              }}</el-tag></template
            ></el-table-column
          >
          <el-table-column label="更新限制"
            ><template #default="{ row }">{{
              !row.enabled ? '停用' : row.locked ? '锁定' : '无'
            }}</template></el-table-column
          >
          <el-table-column prop="lastHeartbeatUtc" label="最近心跳 UTC" />
          <el-table-column prop="productionStatus" label="生产状态" />
        </el-table>
        <el-pagination
          v-model:current-page="page"
          :page-size="30"
          :total="filtered.length"
          layout="total, prev, pager, next"
        />
        <p>已选择 {{ selected.length }} 台，创建任务时将固定这份名单。</p>
        <el-button type="primary" :disabled="!selected.length" @click="taskOpen = true"
          >创建更新任务</el-button
        >
      </el-tab-pane>
      <el-tab-pane name="releases" label="版本仓库">
        <el-input v-model="version" placeholder="版本，例如 1.5.0" style="width: 180px" />
        <el-input v-model="notes" placeholder="版本说明" style="width: 320px" />
        <input
          type="file"
          accept=".zip"
          @change="file = ($event.target as HTMLInputElement).files?.[0]"
        />
        <el-button :disabled="!file" @click="upload">上传版本包</el-button>
        <el-table :data="releases"
          ><el-table-column prop="id" label="编号" /><el-table-column
            prop="version"
            label="版本" /><el-table-column prop="sizeBytes" label="字节数" /><el-table-column
            prop="sha256"
            label="SHA-256" /><el-table-column prop="notes" label="说明"
        /></el-table>
      </el-tab-pane>
      <el-tab-pane name="tasks" label="更新任务">
        <el-table :data="tasks">
          <el-table-column prop="name" label="任务" /><el-table-column
            prop="releaseId"
            label="版本编号"
          /><el-table-column prop="state" label="状态" />
          <el-table-column label="终端执行情况" min-width="170"
            ><template #default="{ row }">{{
              progress.get(row.id) || '—'
            }}</template></el-table-column
          >
          <el-table-column label="操作" width="380"
            ><template #default="{ row }">
              <el-button @click="details(row.id)">终端进度</el-button>
              <el-button @click="openDeployment(row.id)">更新策略</el-button>
              <el-button @click="releaseBatch(row.id)">放行下一批</el-button>
              <el-button v-if="row.state === 'draft'" @click="submitReview(row.id)"
                >提交审核</el-button
              >
              <el-button v-if="row.state === 'pendingApproval'" @click="review(row.id, true)"
                >批准</el-button
              >
              <el-button v-if="row.state === 'pendingApproval'" @click="review(row.id, false)"
                >退回</el-button
              >
              <el-button @click="openAudit(row.id)">审计记录</el-button>
              <el-button @click="openOccupations(row.id)">安装占用</el-button>
              <el-button
                v-if="['approved', 'paused'].includes(row.state)"
                @click="state(row.id, 'published')"
                >发布 / 恢复</el-button
              >
              <el-button @click="state(row.id, 'paused')">暂停</el-button>
              <el-button @click="state(row.id, 'withdrawn')">撤回</el-button>
            </template></el-table-column
          >
        </el-table>
      </el-tab-pane>
      <el-tab-pane name="audit" label="操作审计">
        <div class="bar">
          <el-select
            v-model="auditFilter"
            placeholder="全部任务"
            clearable
            filterable
            style="width: 240px"
            @change="queryAudit(1)"
          >
            <el-option
              v-for="t in tasks"
              :key="t.id"
              :value="t.id"
              :label="'#' + t.id + ' ' + t.name"
            />
          </el-select>
          <el-select
            v-model="operation"
            placeholder="全部操作"
            clearable
            style="width: 170px"
            @change="queryAudit(1)"
          >
            <el-option v-for="(label, key) in actions" :key="key" :value="key" :label="label" />
          </el-select>
          <el-button :disabled="!records.length" @click="exportPage">导出本页（脱敏）</el-button>
        </div>
        <el-table :data="records">
          <el-table-column prop="createdUtc" label="时间 UTC" min-width="165" />
          <el-table-column label="任务 / 版本" min-width="150"
            ><template #default="{ row }">{{ taskLabel(row.taskId) }}</template></el-table-column
          >
          <el-table-column prop="actorId" label="账号或终端" min-width="135" />
          <el-table-column label="操作"
            ><template #default="{ row }">{{
              actions[row.action] || row.action
            }}</template></el-table-column
          >
          <el-table-column prop="detail" label="说明" min-width="220" show-overflow-tooltip />
        </el-table>
        <el-pagination
          :current-page="auditPage"
          :total="auditTotal"
          :page-size="50"
          layout="total, prev, pager, next"
          @current-change="queryAudit"
        />
        <p class="hint"
          >记录任务审批、发布、安装许可及执行结果。导出仅包含时间、任务编号、操作和执行方类型。</p
        >
      </el-tab-pane>
    </el-tabs>
    <el-dialog v-model="auditOpen" title="任务审计记录" width="850px">
      <p>最多显示最近 500 条。</p>
      <el-table :data="audits"
        ><el-table-column prop="createdUtc" label="时间 UTC" /><el-table-column
          prop="actorId"
          label="账号编号" /><el-table-column prop="action" label="操作" /><el-table-column
          prop="detail"
          label="说明"
          min-width="250"
      /></el-table>
    </el-dialog>
    <el-dialog v-model="occupationsOpen" title="安装占用核实" width="850px">
      <p
        >许可过期不会自动释放。现场确认安装已停止，且终端上报新的空闲心跳后，可以核实解除。解除后任务保持暂停。</p
      >
      <el-table :data="occupations"
        ><el-table-column prop="id" label="许可编号" /><el-table-column
          prop="terminalId"
          label="终端编号"
        /><el-table-column prop="lineCode" label="线体" /><el-table-column
          prop="expiresUtc"
          label="有效期 UTC"
        /><el-table-column label="操作"
          ><template #default="{ row }"
            ><el-button @click="reconcile(row.id)">现场核实解除</el-button></template
          ></el-table-column
        ></el-table
      >
    </el-dialog>
    <el-dialog v-model="deploymentOpen" title="维护窗口及批次" width="550px">
      <el-form label-width="130px">
        <el-form-item label="维护开始"
          ><el-date-picker v-model="deployment.windowStart" type="datetime"
        /></el-form-item>
        <el-form-item label="维护结束"
          ><el-date-picker v-model="deployment.windowEnd" type="datetime"
        /></el-form-item>
        <el-form-item label="每批台数"
          ><el-input-number v-model="deployment.batchSize" :min="1" :max="1000"
        /></el-form-item>
        <el-form-item label="任务同时安装"
          ><el-input-number v-model="deployment.maxParallel" :min="1" :max="100"
        /></el-form-item>
        <el-form-item label="同线同时安装"
          ><el-input-number
            v-model="deployment.perLineParallel"
            :min="1"
            :max="deployment.maxParallel"
        /></el-form-item>
      </el-form>
      <p
        >已放行
        {{ deployment.releasedCount }} 台。时间按当前电脑时区显示。策略仅能在草稿阶段修改。</p
      >
      <p>发布后需手动放行首批，前一批全部成功后才能继续放行。失败或回滚会暂停后续安装。</p>
      <template #footer><el-button @click="saveDeployment">保存策略</el-button></template>
    </el-dialog>
    <el-dialog v-model="terminalOpen" title="登记终端" width="520px">
      <el-form label-width="100px">
        <el-form-item v-for="(label, key) in labels" :key="key" :label="label"
          ><el-input v-model="terminal[key]" maxlength="64"
        /></el-form-item>
      </el-form>
      <el-button @click="register">生成注册码</el-button>
      <p>注册码有效 30 分钟，仅显示一次，请保存后交给现场登记。</p>
      <pre v-if="registration">{{ registration }}</pre>
    </el-dialog>
    <el-dialog v-model="taskOpen" title="创建更新任务" width="540px">
      <el-input v-model="taskName" placeholder="任务名称" maxlength="128" />
      <el-select v-model="releaseId" placeholder="目标版本"
        ><el-option v-for="r in releases" :key="r.id" :label="r.version" :value="r.id"
      /></el-select>
      <p
        >以下
        {{ selected.length }} 台终端会成为固定目标，锁定或版本不符合要求时服务器将拒绝整批创建。</p
      >
      <el-tag
        v-for="t in selected"
        :key="t.id"
        closable
        @close="selected = selected.filter((x) => x.id !== t.id)"
        >{{ t.name }}</el-tag
      >
      <template #footer><el-button @click="createTask">保存草稿</el-button></template>
    </el-dialog>
    <el-dialog v-model="detailOpen" title="终端执行进度"
      ><el-table :data="targets"
        ><el-table-column prop="terminalId" label="终端编号" /><el-table-column
          prop="state"
          label="状态" /><el-table-column prop="actualVersion" label="实际版本" /><el-table-column
          prop="updatedUtc"
          label="更新时间 UTC" /></el-table
    ></el-dialog>
  </main>
</template>
<script setup lang="ts">
  import { ref, computed, onMounted, onBeforeUnmount, watch } from 'vue'
  import { ElMessage, ElMessageBox, type TableInstance } from 'element-plus'
  import {
    applicationRequest,
    ensureApplicationToken,
    normalizeObject
  } from '@/utils/system-applications/client'
  import { useUserStore } from '@/store/modules/user'
  import { getApiUrl } from '@/utils/runtime-config'
  interface Terminal {
    id: number
    name: string
    deviceId: string
    lineCode: string
    processCode: string
    stationCode: string
    currentVersion: string
    lastHeartbeatUtc?: string
    productionStatus: string
    locked: boolean
    enabled: boolean
  }
  interface Release {
    id: number
    version: string
  }
  interface Task {
    id: number
    name: string
    state: string
    releaseId: number
  }
  const busy = ref(false),
    terminalOpen = ref(false),
    taskOpen = ref(false),
    detailOpen = ref(false)
  const terminals = ref<Terminal[]>([]),
    selected = ref<Terminal[]>([]),
    releases = ref<Release[]>([]),
    tasks = ref<Task[]>([]),
    targets = ref<Record<string, unknown>[]>([])
  const page = ref(1)
  const line = ref(''),
    process = ref(''),
    version = ref(''),
    notes = ref(''),
    file = ref<File>(),
    taskName = ref(''),
    releaseId = ref<number>(),
    registration = ref('')
  const labels = { name: '名称', lineCode: '线体', processCode: '工序', stationCode: '工位' }
  const terminal = ref({ name: '', lineCode: '', processCode: '', stationCode: '' })
  const tab = ref('overview')
  type Dimension = 'currentVersion' | 'processCode' | 'productionStatus'
  const dimension = ref<Dimension>('currentVersion')
  const group = ref<{ field: Dimension; key: string } | null>(null)
  type Overview = { serverUtc: string; counts: { taskId: number; state: string; count: number }[] }
  const summary = ref<Overview>({ serverUtc: '', counts: [] })
  function online(lastHeartbeatUtc?: string) {
    if (!lastHeartbeatUtc || !summary.value.serverUtc) return false
    const age = utcDate(summary.value.serverUtc).getTime() - utcDate(lastHeartbeatUtc).getTime()
    return age >= 0 && age <= 90000
  }
  const eligible = (t: Terminal) => t.enabled && !t.locked
  const countStates = (...states: string[]) =>
    summary.value.counts.reduce((sum, c) => sum + (states.includes(c.state) ? c.count : 0), 0)
  const metrics = computed(() => [
    { label: '登记终端', value: terminals.value.length },
    { label: '在线终端', value: terminals.value.filter((t) => online(t.lastHeartbeatUtc)).length },
    { label: '待安装（已下载）', value: countStates('downloaded') },
    { label: '失败 / 回滚失败', value: countStates('failed', 'rollbackFailed') },
    { label: '已回滚', value: countStates('rolledBack') },
    { label: '结果未知', value: countStates('unknown') }
  ])
  const distribution = computed(() => {
    const groups = new Map<string, { key: string; total: number; online: number; locked: number }>()
    for (const t of terminals.value) {
      const key = t[dimension.value] || ''
      const entry = groups.get(key) ?? { key, total: 0, online: 0, locked: 0 }
      entry.total++
      if (online(t.lastHeartbeatUtc)) entry.online++
      if (t.locked) entry.locked++
      groups.set(key, entry)
    }
    return [...groups.values()].sort((a, b) => b.total - a.total)
  })
  const progress = computed(() => {
    const result = new Map<number, string>()
    for (const c of summary.value.counts) {
      const before = result.get(c.taskId)
      result.set(c.taskId, (before ? before + ' · ' : '') + c.state + ' ' + c.count)
    }
    return result
  })
  function inspect(key: string) {
    line.value = process.value = ''
    group.value = { field: dimension.value, key }
    tab.value = 'terminals'
  }
  watch([line, process, group], () => {
    page.value = 1
    clearSelection()
  })
  type RecordRow = {
    createdUtc: string
    actorId: string
    taskId: number
    action: string
    detail: string
  }
  const records = ref<RecordRow[]>([]),
    auditPage = ref(1),
    auditTotal = ref(0)
  const auditFilter = ref<number>(),
    operation = ref('')
  const actions: Record<string, string> = {
    submit: '提交',
    approve: '批准',
    reject: '退回',
    configure: '配置策略',
    published: '发布 / 恢复',
    paused: '暂停',
    withdrawn: '撤回',
    releaseBatch: '放行批次',
    permit: '安装许可',
    result: '执行结果',
    reconcile: '核实解除'
  }
  function taskLabel(id: number) {
    const t = tasks.value.find((t) => t.id === id)
    return (
      '#' +
      id +
      ' ' +
      (t?.name ?? '') +
      ' / ' +
      (releases.value.find((r) => r.id === t?.releaseId)?.version ?? '—')
    )
  }
  async function queryAudit(n: number) {
    records.value = []
    auditPage.value = n
    await act(async () => {
      const params = new URLSearchParams({ page: String(n) })
      if (auditFilter.value) params.set('taskId', String(auditFilter.value))
      if (operation.value) params.set('operation', operation.value)
      const data = await request<{ rows: RecordRow[]; total: number }>('audits?' + params)
      records.value = data.rows
      auditTotal.value = data.total
    })
  }
  watch(tab, (t) => {
    if (t === 'audit') void queryAudit(1)
  })
  function exportPage() {
    const rows = records.value.map((r) =>
      [
        r.createdUtc,
        r.taskId,
        actions[r.action] ?? '其他',
        r.actorId.startsWith('device:') ? '终端' : '用户'
      ].join(',')
    )
    const blob = new Blob(['\uFEFF时间 UTC,任务编号,操作,执行方\r\n' + rows.join('\r\n')], {
      type: 'text/csv;charset=utf-8'
    })
    const link = document.createElement('a')
    link.href = URL.createObjectURL(blob)
    link.download = '任务审计-' + auditPage.value + '.csv'
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 1000)
  }
  const filtered = computed(() =>
    terminals.value.filter(
      (t) =>
        (!group.value || (t[group.value.field] || '') === group.value.key) &&
        (!line.value || t.lineCode.includes(line.value)) &&
        (!process.value || t.processCode.includes(process.value))
    )
  )
  function utcDate(value: string) {
    return new Date(/[zZ]|[+-]\d{2}:\d{2}$/.test(value) ? value : value.replace(' ', 'T') + 'Z')
  }
  const auditOpen = ref(false),
    occupationsOpen = ref(false)
  const auditTaskId = ref(0)
  const audits = ref<Record<string, unknown>[]>([])
  const occupations = ref<Record<string, unknown>[]>([])
  async function submitReview(id: number) {
    await act(async () => {
      await request('tasks/' + id + '/submit', {})
      ElMessage.success('已提交，请其他管理员复核')
    })
    await load()
  }
  async function review(id: number, approve: boolean) {
    try {
      const { value } = await ElMessageBox.prompt(
        '请输入审核意见，提交人不能审核自己的任务',
        '任务审核',
        { inputValidator: (v: string) => !!v?.trim() || '请填写意见' }
      )
      await act(async () => {
        await request('tasks/' + id + (approve ? '/approve' : '/reject'), { note: value })
      })
      await load()
    } catch {
      /* 用户取消 */
    }
  }
  async function openAudit(id: number) {
    await act(async () => {
      audits.value = await request<Record<string, unknown>[]>('tasks/' + id + '/audits')
      auditOpen.value = true
    })
  }
  async function openOccupations(id: number) {
    await act(async () => {
      auditTaskId.value = id
      occupations.value = await request<Record<string, unknown>[]>('tasks/' + id + '/occupations')
      occupationsOpen.value = true
    })
  }
  async function reconcile(permitId: number) {
    try {
      const version = await ElMessageBox.prompt('填写现场已核实的实际运行版本', '核实版本', {
        inputValidator: (v: string) => !!v?.trim() || '请填写版本'
      })
      const note = await ElMessageBox.prompt('填写现场检查依据和处理结果', '核实说明', {
        inputValidator: (v: string) => !!v?.trim() || '请填写说明'
      })
      await ElMessageBox.confirm(
        '确认已现场检查更新进程停止或已恢复，且终端不在安装中？',
        '解除安装占用'
      )
      await act(async () => {
        await request('tasks/' + auditTaskId.value + '/reconcile', {
          permitId,
          actualVersion: version.value,
          note: note.value,
          confirmed: true
        })
        ElMessage.success('已核实解除，任务保持暂停')
      })
      await openOccupations(auditTaskId.value)
      await load()
    } catch {
      /* 用户取消 */
    }
  }
  const deploymentOpen = ref(false)
  const deploymentId = ref(0)
  const deployment = ref({
    windowStart: new Date(),
    windowEnd: new Date(Date.now() + 3600000),
    batchSize: 1,
    maxParallel: 1,
    perLineParallel: 1,
    releasedCount: 0
  })
  async function openDeployment(id: number) {
    await act(async () => {
      deploymentId.value = id
      const result = await request<{
        windowStartUtc: string
        windowEndUtc: string
        batchSize: number
        maxParallel: number
        perLineParallel: number
        releasedCount: number
      } | null>('tasks/' + id + '/deployment')
      deployment.value = result
        ? {
            ...result,
            windowStart: utcDate(result.windowStartUtc),
            windowEnd: utcDate(result.windowEndUtc)
          }
        : {
            windowStart: new Date(),
            windowEnd: new Date(Date.now() + 3600000),
            batchSize: 1,
            maxParallel: 1,
            perLineParallel: 1,
            releasedCount: 0
          }
      deploymentOpen.value = true
    })
  }
  async function saveDeployment() {
    await act(async () => {
      await request('tasks/' + deploymentId.value + '/deployment', {
        ...deployment.value,
        windowStart: new Date(deployment.value.windowStart).toISOString(),
        windowEnd: new Date(deployment.value.windowEnd).toISOString()
      })
      deploymentOpen.value = false
      ElMessage.success('策略已保存')
    })
  }
  async function releaseBatch(id: number) {
    try {
      await ElMessageBox.confirm('确认放行下一批终端安装？', '分批发布')
      await act(async () => {
        await request('tasks/' + id + '/release-batch', {})
        ElMessage.success('批次已放行')
      })
    } catch {
      /* 用户取消 */
    }
  }
  const request = <T,>(path: string, data?: unknown) =>
    applicationRequest<T>('/api/maintenance/' + path, data)
  async function act(action: () => Promise<void>) {
    busy.value = true
    try {
      await action()
    } catch (e) {
      ElMessage.error(e instanceof Error ? e.message : '操作失败')
    } finally {
      busy.value = false
    }
  }
  type Board = {
    id: string
    line: string
    kind: string
    health: string
    editing: boolean
    online: boolean
    status: string
    seen: string
  }
  const boards = ref<Board[]>([])
  const boardError = ref('')
  const healthLabels: Record<string, string> = {
    ok: '正常',
    waiting: '等待数据',
    error: '请求失败',
    stale: '超时或异常'
  }
  let boardTimer: number | undefined
  let boardSeq = 0
  async function listBoards() {
    const seq = ++boardSeq
    try {
      const rows = await request<Board[]>('boards')
      if (seq !== boardSeq) return
      boards.value = rows
      boardError.value = ''
    } catch {
      if (seq === boardSeq) boardError.value = '看板状态获取失败，列表可能已过期'
    }
  }
  watch(tab, (value) => {
    window.clearInterval(boardTimer)
    if (value === 'boards') {
      void listBoards()
      boardTimer = window.setInterval(listBoards, 10000)
    }
  })
  onBeforeUnmount(() => window.clearInterval(boardTimer))
  async function reloadBoard(id: string, line: string) {
    const confirm = await ElMessageBox.confirm(
      '确认重新加载 ' + line + ' 的看板页面 ' + id.slice(0, 8) + '？',
      '远程刷新'
    ).catch(() => false)
    if (!confirm) return
    await act(async () => {
      await request('boards/' + id + '/refresh', {})
      ElMessage.success('已下发，等待页面重新上报')
      await listBoards()
    })
  }
  async function load() {
    if (tab.value === 'boards') return listBoards()
    await act(async () => {
      ;[terminals.value, releases.value, tasks.value, summary.value] = await Promise.all([
        request<Terminal[]>('terminals'),
        request<Release[]>('releases'),
        request<Task[]>('tasks'),
        request<Overview>('overview')
      ])
      clearSelection()
      if (tab.value === 'audit') await queryAudit(1)
    })
  }
  const terminalTable = ref<TableInstance>()
  function clearSelection() {
    terminalTable.value?.clearSelection()
    selected.value = []
  }
  function selectAll() {
    clearSelection()
    filtered.value.filter(eligible).forEach((t) => terminalTable.value?.toggleRowSelection(t, true))
  }
  async function register() {
    await act(async () => {
      registration.value = JSON.stringify(await request('terminals', terminal.value), null, 2)
    })
    await load()
  }
  async function upload() {
    if (!file.value) return
    await act(async () => {
      const body = new FormData()
      body.append('file', file.value!)
      body.append('version', version.value)
      body.append('notes', notes.value)
      const token = await ensureApplicationToken(useUserStore().accessToken)
      const response = await fetch(getApiUrl('/api/maintenance/releases'), {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + token.replace(/^Bearer\s+/i, '') },
        body
      })
      const p = normalizeObject<{ code: number; msg: string }>(await response.json())
      if (!response.ok || p.code !== 200) throw new Error(p.msg || '上传失败')
      ElMessage.success('上传完成')
    })
    await load()
  }
  async function createTask() {
    await act(async () => {
      await request('tasks', {
        name: taskName.value,
        releaseId: releaseId.value,
        terminalIds: selected.value.map((t) => t.id)
      })
      taskOpen.value = false
    })
    await load()
  }
  async function state(id: number, value: string) {
    try {
      await ElMessageBox.confirm('确认执行此任务操作？', '更新任务')
      await act(async () => {
        await request('tasks/' + id + '/' + value, {})
      })
      await load()
    } catch {
      /* 用户取消 */
    }
  }
  async function details(id: number) {
    await act(async () => {
      targets.value = await request<Record<string, unknown>[]>('tasks/' + id + '/targets')
      detailOpen.value = true
    })
  }
  onMounted(load)
</script>
<style scoped>
  .bar {
    display: flex;
    flex-wrap: wrap;
    gap: 12px;
    align-items: center;
    margin-bottom: 16px;
  }

  header.bar {
    justify-content: space-between;
  }

  h2 {
    font-size: 22px;
    font-weight: 600;
  }

  .metrics {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(145px, 1fr));
    gap: 14px;
  }

  .hint {
    margin: 14px 0 20px;
    font-size: 13px;
    color: var(--el-text-color-secondary);
  }

  .el-table,
  .el-pagination {
    margin-top: 16px;
  }
</style>
