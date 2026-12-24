<template>
  <div class="source-page">
    <el-card shadow="never">
      <div class="heading">
        <div>
          <h2>设备数据源</h2>
          <p>按租户和设备标识沿用原绑定。切换策略后，下一条有效数据到达时生效。</p>
        </div>
        <el-button :loading="busy" @click="load">刷新</el-button>
      </div>
      <div class="metrics">
        <div v-for="item in metrics" :key="item.label">
          <span>{{ item.label }}</span
          ><strong>{{ item.value }}</strong>
        </div>
      </div>
      <el-alert
        v-if="failed"
        type="warning"
        :closable="false"
        :title="'有 ' + failed + ' 条看板样本正在等待重试，请核对后台日志'"
      />
    </el-card>
    <el-card shadow="never" v-loading="busy">
      <div class="filters">
        <el-input
          v-model="search"
          clearable
          placeholder="设备标识、模型或租户"
          style="width: 240px"
        />
        <el-select v-model="line" clearable filterable placeholder="全部线体" style="width: 150px">
          <el-option v-for="key in lines" :key="key" :label="key" :value="key" />
        </el-select>
        <el-select v-model="model" clearable filterable placeholder="全部模型" style="width: 170px">
          <el-option v-for="key in models" :key="key" :label="key" :value="key" />
        </el-select>
        <el-checkbox v-model="onlyBound">仅看已绑定</el-checkbox>
        <el-checkbox v-model="onlyIssues">仅看待核对</el-checkbox>
        <el-button type="primary" :disabled="!selected.length" @click="open(selected)"
          >批量设置（{{ selected.length }}）</el-button
        >
        <el-button :disabled="!selected.length" @click="table?.clearSelection()"
          >取消选择</el-button
        >
      </div>
      <el-table
        ref="table"
        :data="pageRows"
        :row-key="rowKey"
        max-height="620"
        @selection-change="setSelected"
      >
        <el-table-column type="selection" reserve-selection width="45" />
        <el-table-column label="业务设备 / 租户" min-width="204" fixed="left">
          <template #default="{ row }"
            ><b>{{ row.deviceMark }}</b
            ><p>{{ row.tenantMark }} · {{ row.modelMark || '未分类' }}</p></template
          >
        </el-table-column>
        <el-table-column label="线体 / 关联项" min-width="145">
          <template #default="{ row }">
            <el-tooltip
              v-if="row.bindings.length"
              :content="row.bindings.join('，')"
              placement="top"
            >
              <span>{{ row.lines.join('、') }} · {{ row.bindings.length }} 项</span> </el-tooltip
            ><span v-else>—</span>
          </template>
        </el-table-column>
        <el-table-column label="当前来源" min-width="110">
          <template #default="{ row }"
            ><el-tag :type="row.active === 'TclIot' ? 'success' : 'info'">{{
              source(row.active)
            }}</el-tag></template
          >
        </el-table-column>
        <el-table-column label="策略" min-width="132"
          ><template #default="{ row }">{{ label(row.mode) }}</template></el-table-column
        >
        <el-table-column label="IoT 设备" min-width="185"
          ><template #default="{ row }"
            >{{ row.iotDevice || '未匹配' }}<p v-if="row.iotAlias">已使用别名</p></template
          ></el-table-column
        >
        <el-table-column label="IoT 兼容检查" min-width="150">
          <template #default="{ row }">
            <el-tooltip v-if="row.issues.length" :content="row.issues.join('，')"
              ><el-tag type="warning">待核对 {{ row.issues.length }} 项</el-tag></el-tooltip
            >
            <el-tag v-else type="success">配置匹配</el-tag>
          </template>
        </el-table-column>
        <el-table-column label="快照接收时间" prop="lastReceived" min-width="175" />
        <el-table-column label="操作" width="132" fixed="right">
          <template #default="{ row }"
            ><el-button link type="primary" @click="open([row as Row])">设置</el-button
            ><el-button link @click="details(row as Row)">详情</el-button></template
          >
        </el-table-column>
      </el-table>
      <el-pagination
        v-model:current-page="page"
        layout="total, prev, pager, next, jumper"
        :page-size="30"
        :total="filtered.length"
      />
    </el-card>
    <el-dialog
      v-model="editing"
      title="设置生效来源"
      width="min(540px, 94vw)"
      :close-on-click-modal="false"
    >
      <el-form label-position="top">
        <el-form-item label="影响设备"
          ><div class="selection">{{
            targets.map((r) => r.tenantMark + ' / ' + r.deviceMark).join('，')
          }}</div></el-form-item
        >
        <el-form-item label="来源策略">
          <el-select v-model="mode"
            ><el-option v-for="m in modes" :key="m.value" :value="m.value" :label="m.name"
          /></el-select>
          <p>{{ modes.find((m) => m.value === mode)?.hint }}</p>
        </el-form-item>
        <el-form-item v-if="targets.length === 1" label="IoT 别名（可选，仅同租户）">
          <el-select v-model="alias" filterable clearable placeholder="留空按原标识匹配">
            <el-option
              v-for="d in aliasOptions"
              :key="d.deviceMark"
              :label="d.deviceMark + ' · ' + d.modelMark"
              :value="d.deviceMark"
              :disabled="!d.enabled"
            />
          </el-select>
          <p>旧码仍供看板使用。仅在确认设备对应、字段含义与单位相同后设置。</p>
        </el-form-item>
        <el-alert
          :closable="false"
          type="info"
          title="增量计数器切换时重新建立基线，已累计数量保留。过站记录仍按原始事件统计。"
        />
      </el-form>
      <template #footer
        ><el-button @click="editing = false">取消</el-button
        ><el-button :loading="saving" @click="save(true)">恢复原来源</el-button
        ><el-button :loading="saving" type="primary" @click="save(false)"
          >确认设置</el-button
        ></template
      >
    </el-dialog>
    <el-drawer v-model="viewing" size="min(650px,96vw)" :title="detail?.deviceMark">
      <template v-if="detail">
        <p
          >原来源 {{ source(detail.original) }} · 生效来源 {{ source(detail.active) }} ·
          {{ label(detail.mode) }}</p
        >
        <h3>看板与卡片</h3><p>{{ detail.bindings.join('，') || '暂无关联' }}</p>
        <h3>IoT 配置核对</h3><p>最近成功采集（UTC）{{ detail.lastSuccessAtUtc || '—' }}</p>
        <p>{{
          detail.issues.join('，') || '模型及配置路径匹配，请另行核对数值、单位及枚举含义。'
        }}</p>
        <h3>各来源最近接收（UTC）</h3>
        <el-table :data="detail.sources"
          ><el-table-column label="来源" width="95"
            ><template #default="{ row }">{{ source(row.kind) }}</template></el-table-column
          >
          <el-table-column prop="physicalDevice" label="设备" /><el-table-column
            prop="seenAtUtc"
            label="时间"
            width="175"
          />
          <el-table-column label="处理"
            ><template #default="{ row }">{{
              reasons[row.decision] || row.decision
            }}</template></el-table-column
          ></el-table
        >
        <h3>切换记录（UTC）</h3
        ><p>依次显示策略、实际来源、别名。system 表示数据到达时的自动切换。</p>
        <el-table :data="audit" max-height="360"
          ><el-table-column prop="atUtc" label="时间" width="165" />
          <el-table-column prop="actor" label="操作人" /><el-table-column
            prop="before"
            label="原设置" /><el-table-column prop="after" label="新设置"
        /></el-table>
      </template>
    </el-drawer>
  </div>
</template>

<script setup lang="ts">
  import { ref, computed, watch, onMounted } from 'vue'
  import { ElMessage, ElMessageBox } from 'element-plus'
  import { applicationRequest } from '@/utils/system-applications/client'
  defineOptions({ name: 'EdgeSourceManagement' })
  type Device = { tenantMark: string; deviceMark: string; modelMark: string; enabled: boolean }
  type Row = Omit<Device, 'enabled'> & {
    revision: number
    mode: string
    original: string
    active: string
    iotAlias: string
    iotDevice?: string
    lastReceived?: string
    lastSuccessAtUtc?: string
    lines: string[]
    bindings: string[]
    issues: string[]
    sources: { kind: string; seenAtUtc: string; physicalDevice: string; decision: string }[]
  }
  type Change = { atUtc: string; actor: string; before: string; after: string }
  const url = '/api/EdgeGateway/tcl-iot/sources'
  const modes = [
    {
      value: 'Keep',
      name: '保持原来源',
      hint: '沿用升级前的快照来源；没有历史快照时采用首个有效来源。'
    },
    { value: 'Http', name: '仅 HTTP', hint: '只允许 HTTP 报文更新设备数据。' },
    { value: 'Mqtt', name: '仅 MQTT', hint: '请先确认服务器已订阅该设备的上行主题。' },
    { value: 'TclIot', name: '仅 TCL IoT', hint: '切换前检查 IoT 连接、设备、模型和字段。' },
    {
      value: 'PreferLegacy',
      name: '原接收优先',
      hint: '优先原 HTTP 或 MQTT，超时后允许备用来源接管。'
    },
    { value: 'PreferIot', name: 'IoT 优先', hint: 'IoT 超时后允许原接收接管，主来源恢复时切回。' }
  ]
  const reasons: Record<string, string> = {
    Standby: '备用',
    SnapshotApplied: '已生效',
    ModelConflict: '模型冲突',
    OlderIgnored: '旧报文'
  }
  const source = (value: string) =>
    ({ Http: 'HTTP', Mqtt: 'MQTT', TclIot: 'TCL IoT' })[value] || value || '待接收'
  const label = (value: string) => modes.find((x) => x.value === value)?.name || value
  const busy = ref(false),
    saving = ref(false),
    editing = ref(false),
    viewing = ref(false)
  const table = ref<{ clearSelection: () => void }>()
  const rows = ref<Row[]>([]),
    options = ref<Device[]>([]),
    selected = ref<Row[]>([]),
    targets = ref<Row[]>([]),
    detail = ref<Row>(),
    audit = ref<Change[]>([])
  const search = ref(''),
    model = ref(''),
    line = ref(''),
    mode = ref('Keep'),
    alias = ref('')
  const onlyIssues = ref(false),
    onlyBound = ref(false),
    page = ref(1),
    pending = ref(0),
    failed = ref(0)
  const rowKey = (r: Row) => JSON.stringify([r.tenantMark, r.deviceMark])
  const setSelected = (list: Row[]) => {
    selected.value = list
  }
  const metrics = computed(() => [
    { label: '业务设备', value: rows.value.length },
    { label: '已绑定看板或卡片', value: rows.value.filter((r) => r.bindings.length).length },
    { label: 'IoT 待核对', value: rows.value.filter((r) => r.issues.length).length },
    { label: '统计待处理', value: pending.value }
  ])
  const lines = computed(() => Array.from(new Set(rows.value.flatMap((r) => r.lines))).sort())
  const models = computed(() =>
    Array.from(new Set(rows.value.map((r) => r.modelMark).filter(Boolean))).sort()
  )
  const filtered = computed(() =>
    rows.value.filter(
      (r) =>
        (!onlyBound.value || r.bindings.length) &&
        (!onlyIssues.value || r.issues.length) &&
        (!line.value || r.lines.includes(line.value)) &&
        (!model.value || r.modelMark === model.value) &&
        [r.deviceMark, r.modelMark, r.tenantMark, r.iotDevice]
          .join(' ')
          .toLowerCase()
          .includes(search.value.trim().toLowerCase())
    )
  )
  const pageRows = computed(() => filtered.value.slice((page.value - 1) * 30, page.value * 30))
  const aliasOptions = computed(() =>
    options.value.filter(
      (d) =>
        d.tenantMark === targets.value[0]?.tenantMark &&
        d.deviceMark !== targets.value[0]?.deviceMark
    )
  )
  watch([search, line, model, onlyBound, onlyIssues], () => {
    page.value = 1
    table.value?.clearSelection()
  })
  const errorText = (e: unknown) => (e instanceof Error ? e.message : '操作失败')
  async function load() {
    busy.value = true
    try {
      const data = await applicationRequest<{
        rows: Row[]
        options: Device[]
        pending: number
        failed: number
      }>(url)
      rows.value = data.rows
      options.value = data.options
      pending.value = data.pending
      failed.value = data.failed
      table.value?.clearSelection()
    } catch (e) {
      ElMessage.error(errorText(e))
    } finally {
      busy.value = false
    }
  }
  function open(list: Row[]) {
    targets.value = [...list]
    mode.value = list.length === 1 ? list[0].mode : 'Keep'
    alias.value = list.length === 1 ? list[0].iotAlias : ''
    editing.value = true
  }
  async function details(r: Row) {
    detail.value = r
    viewing.value = true
    audit.value = []
    try {
      const result = await applicationRequest<Change[]>(
        url + '/audit?' + new URLSearchParams({ tenant: r.tenantMark, device: r.deviceMark })
      )
      if (detail.value === r) audit.value = result
    } catch (e) {
      ElMessage.error(errorText(e))
    }
  }
  async function save(restore: boolean) {
    try {
      await ElMessageBox.confirm(
        '确认对 ' +
          targets.value.length +
          ' 台设备' +
          (restore ? '恢复原来源并清除别名' : '应用“' + label(mode.value) + '”') +
          '？',
        '切换确认',
        { type: 'warning' }
      )
    } catch {
      return
    }
    saving.value = true
    try {
      await applicationRequest(
        url,
        targets.value.map((r) => ({
          tenantMark: r.tenantMark,
          deviceMark: r.deviceMark,
          revision: r.revision,
          mode: restore ? 'Keep' : mode.value,
          iotAlias: restore ? '' : targets.value.length === 1 ? alias.value : r.iotAlias
        }))
      )
      ElMessage.success('设置已保存，等待新数据')
      editing.value = false
      await load()
    } catch (e) {
      ElMessage.error(errorText(e))
    } finally {
      saving.value = false
    }
  }
  onMounted(load)
</script>
<style scoped>
  .source-page {
    display: grid;
    gap: 16px;
    min-width: 0;
  }

  .source-page > * {
    min-width: 0;
  }

  .heading,
  .filters {
    display: flex;
    flex-wrap: wrap;
    gap: 12px;
    align-items: center;
  }

  .heading {
    justify-content: space-between;
  }

  .filters {
    margin-bottom: 16px;
  }

  .metrics {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(145px, 1fr));
    gap: 14px;
    margin: 18px 0 6px;
  }

  .metrics div {
    padding: 14px 18px;
    background: var(--el-fill-color-light);
    border-radius: 8px;
  }

  .metrics strong {
    display: block;
    margin-top: 6px;
    font-size: 24px;
  }

  p,
  .metrics span {
    font-size: 13px;
    line-height: 1.6;
    color: var(--el-text-color-secondary);
    overflow-wrap: anywhere;
  }

  h2 {
    margin: 0 0 4px;
    font-size: 18px;
  }

  h3 {
    margin: 22px 0 8px;
    font-size: 15px;
  }

  .selection {
    max-height: 110px;
    overflow: auto;
  }

  .el-pagination {
    justify-content: flex-end;
    margin-top: 16px;
    overflow: auto;
  }
</style>
