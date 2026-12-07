import { useState, useEffect, useRef } from 'react'
import { useNavigate, useLocation } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { deleteItemCascade, getItemProofCount } from '../lib/items'
import { CATEGORY_COLORS, CATEGORY_LABELS, catColor, catLabel, catColorDark } from '../lib/categories'
import { Breadcrumb, NoteCell, Modal, FormGroup, EditableCell, TagCell } from '../components/ui'
import {
  format, startOfMonth, endOfMonth, startOfWeek, endOfWeek,
  startOfYear, endOfYear,
  addDays, addMonths, subMonths, isSameMonth, isSameDay,
} from 'date-fns'

// The per-client hub project. Named with a leading dash so it sorts first
// alphabetically. If this convention changes, this is the only line to edit.
const TODO_PROJECT = '- ToDo'
// Work status for open items (project_items.work_status, nullable). Status (Open/Complete) is separate.
const WORK_STATUSES = ['Work On', 'On Hold', 'Follow Up']

// URL link icons + button style — ported verbatim from CashFlow.jsx
function EditLinkIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/>
      <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/>
    </svg>
  )
}

function ExternalLinkIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>
      <polyline points="15 3 21 3 21 9"/>
      <line x1="10" y1="14" x2="21" y2="3"/>
    </svg>
  )
}

const ICON_BTN = {
  border: '1px solid var(--border)', borderRadius: 4, padding: '2px 5px',
  cursor: 'pointer', background: 'var(--bg3)', color: 'var(--text2)',
  display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
  lineHeight: 1,
}

export default function CalendarPage() {
  useEffect(() => { document.title = 'Calendar' }, [])
  const navigate  = useNavigate()
  const location  = useLocation()
  const [events, setEvents]           = useState([])
  const [loading, setLoading]         = useState(true)
  const [current, setCurrent]         = useState(new Date())
  const [selectedDay, setSelectedDay] = useState(null)
  const [filterClient,  setFilterClient]  = useState(() => localStorage.getItem('cal_filterClient') || '')
  const [filterProject, setFilterProject] = useState(() => localStorage.getItem('cal_filterProject') ?? TODO_PROJECT)   // hub on first visit; ?? keeps a saved '' meaning "no filter"
  const clientScopeSnap = useRef(null)   // remembers list state before a per-row client isolate, so the second toggle restores it
  const [filterItem,    setFilterItem]    = useState('')
  const [filterNote,    setFilterNote]    = useState('')   // List only: text search across item notes
  const [filterTag,     setFilterTag]     = useState('')
  const [filterCategories, setFilterCategories] = useState(() => (localStorage.getItem('cal_category') || '').split(',').filter(Boolean))   // multi-select; legacy single value loads as a 1-item array
  const [catMenuOpen, setCatMenuOpen] = useState(false)
  const catMenuRef = useRef(null)
  const [filterStatus,  setFilterStatus]  = useState(() => localStorage.getItem('cal_status') || '')
  const [filterWorkStatus, setFilterWorkStatus] = useState(() => localStorage.getItem('cal_workStatus') || '')   // List only: '' = all, '__none__' = no work status set, else a WORK_STATUSES value
  const [filterHot,     setFilterHot]     = useState(() => localStorage.getItem('cal_hot') === '1')
  const [filterTypes,   setFilterTypes]   = useState(() => (localStorage.getItem('cal_types') || '').split(',').filter(Boolean))
  const [omitChecked,   setOmitChecked]   = useState(() => localStorage.getItem('cal_omitChk') === '1')   // List only: hide items Chk-stamped today
  const [randomProjectId, setRandomProjectId] = useState(null)   // List "Random" focus — the picked project's id (shows all its items), or null
  const [draggedId,   setDraggedId]   = useState(null)
  const [dragOverIso, setDragOverIso] = useState(null)
  const [listDragIdx, setListDragIdx] = useState(null)   // List reorder (Priority mode)
  const [urlEditId, setUrlEditId] = useState(null)       // List: which row's URL popover is open
  const [urlDraft, setUrlDraft] = useState('')
  const urlInputRef = useRef(null)
  const urlPopoverRef = useRef(null)
  const [listOverIdx, setListOverIdx] = useState(null)
  const [cardOverId,  setCardOverId]  = useState(null)   // Day card reorder drop target
  const [expandedId,  setExpandedId]  = useState(null)   // Month/Week: card click reveals note + date input
  const listDragFrom  = useRef(null)
  const reorderingRef = useRef(false)                     // re-entrancy guard
  const [view, setView] = useState(() => localStorage.getItem('cal_view') || 'list')   // 'day' | 'week' | 'month' | 'list'
  const [allProjects, setAllProjects] = useState([])   // full projects catalog, independent of items
  const [clients, setClients] = useState([])           // Add Item modal options
  const [showAddItem,   setShowAddItem]   = useState(false)
  const [mobilePanel,   setMobilePanel]   = useState(null)   // mobile only: 'menu' | 'filter' | null
  const [npClientId,    setNpClientId]    = useState('')
  const [npProjectSel,  setNpProjectSel]  = useState('')   // project id, or '__new__'
  const [npNewProjName, setNpNewProjName] = useState('')
  const [npItemName,    setNpItemName]    = useState('')
  const [npDate,        setNpDate]        = useState('')   // optional — blank creates an unscheduled item
  const [dateStart, setDateStart] = useState('')   // List view range (yyyy-MM-dd)
  const [dateEnd,   setDateEnd]   = useState('')
  const [scope,     setScope]     = useState(() => localStorage.getItem('cal_scope') || 'all')  // List only: 'scheduled' | 'all'
  const [sortBy,    setSortBy]    = useState(() => localStorage.getItem('cal_sortBy') || 'client')     // List only: 'client' | 'date' | 'priority' | 'clientNo' (Client header click)
  const inFlightRef = useRef(new Set())
  const [selectedIds, setSelectedIds] = useState(() => new Set())   // List batch-select: item ids ticked for a bulk date change
  const [batchDate,   setBatchDate]   = useState('')                // date to apply to the selected items ('' = clear to backlog)
  const [batchHour,   setBatchHour]   = useState('')                // hour to apply to selected items ('' = pick before Apply time)
  const [batchChk,    setBatchChk]    = useState(() => format(new Date(), 'yyyy-MM-dd'))  // Chk date to stamp on selected items (local date, defaults to today)
  const batchBusyRef  = useRef(false)                               // re-entrancy guard for the batch apply

  // Remember where the user left off — mirrors the Tasks page's saved-state pattern
  useEffect(() => {
    localStorage.setItem('cal_view',          view)
    localStorage.setItem('cal_scope',         scope)
    localStorage.setItem('cal_sortBy',        sortBy)
    localStorage.setItem('cal_filterClient',  filterClient)
    localStorage.setItem('cal_filterProject', filterProject)
    localStorage.setItem('cal_status',        filterStatus)
    localStorage.setItem('cal_workStatus',    filterWorkStatus)
    localStorage.setItem('cal_hot',           filterHot ? '1' : '0')
    localStorage.setItem('cal_category',      filterCategories.join(','))
    localStorage.setItem('cal_types',         filterTypes.join(','))
    localStorage.setItem('cal_omitChk',       omitChecked ? '1' : '0')
  }, [view, scope, sortBy, filterClient, filterProject, filterStatus, filterWorkStatus, filterHot, filterCategories, filterTypes, omitChecked])

  // Active clients for the Add Item modal — same query the Projects page uses
  useEffect(() => {
    supabase.from('clients').select('id, company, alias').eq('status', 'active').order('company')
      .then(({ data, error }) => {
        if (error) { console.error('clients load failed:', error); return }
        setClients(data || [])
      })
  }, [])

  // Dropdowns must reflect ALL projects, including ones with no items yet —
  // deriving them from loaded items would hide empty projects entirely.
  useEffect(() => {
    supabase
      .from('projects')
      .select('id, name, category, project_number, client_id, client:clients(company, alias)')
      .then(({ data, error }) => {
        if (error) { console.error('projects catalog load failed:', error); return }
        setAllProjects(data || [])
      })
  }, [])

  // Reschedule an item by drag-drop. Optimistic + rollback, single write, re-entrancy-guarded.
  // newHour: undefined = leave hour untouched · null = clear (any-time) · number = set that hour.
  async function moveItem(id, newDateIso, newHour = undefined) {
    if (!id || inFlightRef.current.has(id)) return       // guard: ignore concurrent fire on same item
    const item = events.find(e => e.id === id)
    if (!item) return
    const nextDate = newDateIso || null                     // empty → back to backlog
    const setHour  = newHour !== undefined
    const nextHour = setHour ? newHour : item.scheduled_hour
    if (item.scheduled_date === nextDate && item.scheduled_hour === nextHour) return   // no-op

    const prevDate = item.scheduled_date
    const prevHour = item.scheduled_hour

    inFlightRef.current.add(id)                            // LOCK synchronously, before any await
    setEvents(prev => prev.map(e => e.id === id ? { ...e, scheduled_date: nextDate, scheduled_hour: nextHour } : e))  // optimistic

    const patch = setHour ? { scheduled_date: nextDate, scheduled_hour: nextHour } : { scheduled_date: nextDate }
    const { error } = await supabase
      .from('project_items')
      .update(patch)
      .eq('id', id)

    if (error) {
      setEvents(prev => prev.map(e => e.id === id ? { ...e, scheduled_date: prevDate, scheduled_hour: prevHour } : e))  // rollback
      console.error('Calendar move failed, reverted:', error)
    }
    inFlightRef.current.delete(id)                         // release
  }

  // ── List batch date change ────────────────────────────────────────────────
  function toggleSelect(id) {
    setSelectedIds(prev => {
      const next = new Set(prev)
      next.has(id) ? next.delete(id) : next.add(id)
      return next
    })
  }

  // Master circle: select every currently displayed row, or clear them if all are already selected.
  function toggleSelectAll() {
    setSelectedIds(prev => {
      const next = new Set(prev)
      const allOn = displayRows.length > 0 && displayRows.every(r => next.has(r.id))
      displayRows.forEach(r => allOn ? next.delete(r.id) : next.add(r.id))
      return next
    })
  }

  async function applyBatchDate() {
    if (batchBusyRef.current) return
    const ids = [...selectedIds]
    if (ids.length === 0) return
    const nextDate = batchDate || null                    // blank → send back to unscheduled backlog

    // snapshot each touched item's prior date so a failure rolls back only those rows
    const prevDates = new Map(events.filter(e => selectedIds.has(e.id)).map(e => [e.id, e.scheduled_date]))

    batchBusyRef.current = true
    setEvents(cur => cur.map(e => selectedIds.has(e.id) ? { ...e, scheduled_date: nextDate } : e))  // optimistic

    const { error } = await supabase
      .from('project_items')
      .update({ scheduled_date: nextDate })
      .in('id', ids)

    if (error) {
      setEvents(cur => cur.map(e => prevDates.has(e.id) ? { ...e, scheduled_date: prevDates.get(e.id) } : e))  // rollback
      console.error('Batch date apply failed, reverted:', error)
    } else {
      setSelectedIds(new Set())
      setBatchDate('')
    }
    batchBusyRef.current = false
  }

  async function applyBatchHour(hourValue) {
    if (batchBusyRef.current) return
    const ids = [...selectedIds]
    if (ids.length === 0) return

    const prevHours = new Map(events.filter(e => selectedIds.has(e.id)).map(e => [e.id, e.scheduled_hour]))

    batchBusyRef.current = true
    setEvents(cur => cur.map(e => selectedIds.has(e.id) ? { ...e, scheduled_hour: hourValue } : e))  // optimistic

    const { error } = await supabase
      .from('project_items')
      .update({ scheduled_hour: hourValue })
      .in('id', ids)

    if (error) {
      setEvents(cur => cur.map(e => prevHours.has(e.id) ? { ...e, scheduled_hour: prevHours.get(e.id) } : e))  // rollback
      console.error('Batch hour apply failed, reverted:', error)
    } else {
      setSelectedIds(new Set())
      setBatchHour('')
    }
    batchBusyRef.current = false
  }

  // Batch Chk stamp. The picker gives a local date; stamp it at local noon so the
  // UTC conversion can never shift it to the previous/next day. clear=true nulls
  // checked_at instead — resets a cycle so checked items rejoin the list and Random.
  async function applyBatchChecked(clear = false) {
    if (batchBusyRef.current) return
    const ids = [...selectedIds]
    if (ids.length === 0 || (!clear && !batchChk)) return
    const stamp = clear ? null : new Date(`${batchChk}T12:00:00`).toISOString()

    const prevChecked = new Map(events.filter(e => selectedIds.has(e.id)).map(e => [e.id, e.checked_at ?? null]))

    batchBusyRef.current = true
    setEvents(cur => cur.map(e => selectedIds.has(e.id) ? { ...e, checked_at: stamp } : e))  // optimistic

    const { error } = await supabase
      .from('project_items')
      .update({ checked_at: stamp })
      .in('id', ids)

    if (error) {
      setEvents(cur => cur.map(e => prevChecked.has(e.id) ? { ...e, checked_at: prevChecked.get(e.id) } : e))  // rollback
      console.error('Batch Chk apply failed, reverted:', error)
    } else {
      setSelectedIds(new Set())
      setBatchChk(format(new Date(), 'yyyy-MM-dd'))
    }
    batchBusyRef.current = false
  }

  // Update item status inline (List). Flipping to Complete stamps completed_date (today,
  // local — UTC-safe via date-fns format); back to Open clears it. Optimistic + rollback,
  // re-entrancy-guarded (shares inFlightRef).
  async function updateItemStatus(id, newStatus) {
    if (!id || inFlightRef.current.has(id)) return
    const item = events.find(e => e.id === id)
    if (!item || item.status === newStatus) return
    const prev = { status: item.status, completed_date: item.completed_date }
    const newCompleted = newStatus === 'Complete' ? format(new Date(), 'yyyy-MM-dd') : null

    inFlightRef.current.add(id)
    setEvents(arr => arr.map(e => e.id === id ? { ...e, status: newStatus, completed_date: newCompleted } : e))

    const { error } = await supabase
      .from('project_items')
      .update({ status: newStatus, completed_date: newCompleted })
      .eq('id', id)

    if (error) {
      setEvents(arr => arr.map(e => e.id === id ? { ...e, status: prev.status, completed_date: prev.completed_date } : e))
      console.error('Status update failed, reverted:', error)
    }
    inFlightRef.current.delete(id)
  }

  // Set an item's work status inline (List): Work On / On Hold / Follow Up, or null.
  // Separate from status (Open/Complete). Optimistic + rollback, re-entrancy-guarded (shares inFlightRef).
  async function updateWorkStatus(id, newVal) {
    if (!id || inFlightRef.current.has(id)) return
    const item = events.find(e => e.id === id)
    const next = newVal || null
    if (!item || (item.work_status || null) === next) return
    const prev = item.work_status ?? null

    inFlightRef.current.add(id)
    setEvents(arr => arr.map(e => e.id === id ? { ...e, work_status: next } : e))

    const { error } = await supabase
      .from('project_items')
      .update({ work_status: next })
      .eq('id', id)

    if (error) {
      setEvents(arr => arr.map(e => e.id === id ? { ...e, work_status: prev } : e))
      console.error('Work status update failed, reverted:', error)
    }
    inFlightRef.current.delete(id)
  }

  // Toggle an item's Hot flag inline (List). Boolean on project_items.is_hot —
  // green (normal) ↔ red (hot). Optimistic + rollback, re-entrancy-guarded (shares inFlightRef).
  async function updateItemHot(id, newVal) {
    if (!id || inFlightRef.current.has(id)) return
    const item = events.find(e => e.id === id)
    if (!item || !!item.is_hot === !!newVal) return
    const prev = item.is_hot

    inFlightRef.current.add(id)
    setEvents(arr => arr.map(e => e.id === id ? { ...e, is_hot: newVal } : e))

    const { error } = await supabase
      .from('project_items')
      .update({ is_hot: newVal })
      .eq('id', id)

    if (error) {
      setEvents(arr => arr.map(e => e.id === id ? { ...e, is_hot: prev } : e))
      console.error('Hot toggle failed, reverted:', error)
    }
    inFlightRef.current.delete(id)
  }

  // Edit an item's completion date inline (List). String in/out ('yyyy-MM-dd') — no Date
  // round-trip, so UTC-safe. Optimistic + rollback, re-entrancy-guarded (shares inFlightRef).
  async function updateCompletedDate(id, dateStr) {
    if (!id || inFlightRef.current.has(id)) return
    const item = events.find(e => e.id === id)
    if (!item) return
    const value = dateStr || null            // empty picker clears it
    if (item.completed_date === value) return
    const prev = item.completed_date

    inFlightRef.current.add(id)
    setEvents(arr => arr.map(e => e.id === id ? { ...e, completed_date: value } : e))

    const { error } = await supabase
      .from('project_items')
      .update({ completed_date: value })
      .eq('id', id)

    if (error) {
      setEvents(arr => arr.map(e => e.id === id ? { ...e, completed_date: prev } : e))
      console.error('Completion date update failed, reverted:', error)
    }
    inFlightRef.current.delete(id)
  }

  // Rename an item inline (List). Blank names are ignored — a name is required.
  // Optimistic + rollback, re-entrancy-guarded (shares inFlightRef).
  async function updateItemName(id, text) {
    if (!id || inFlightRef.current.has(id)) return
    const item = events.find(e => e.id === id)
    if (!item) return
    const value = text && text.trim() ? text.trim() : null
    if (!value || (item.name ?? '') === value) return
    const prev = item.name

    inFlightRef.current.add(id)
    setEvents(arr => arr.map(e => e.id === id ? { ...e, name: value } : e))

    const { error } = await supabase
      .from('project_items')
      .update({ name: value })
      .eq('id', id)
    if (error) {
      console.error('item rename failed:', error)
      setEvents(arr => arr.map(e => e.id === id ? { ...e, name: prev } : e))
    }
    inFlightRef.current.delete(id)
  }

  // Rename a project inline (List). The name lives on `projects`, so every row of that
  // project updates together, plus the projects catalog and an active Project filter.
  // Optimistic + rollback, re-entrancy-guarded (shares inFlightRef, keyed 'proj:<id>').
  async function updateProjectName(projectId, text) {
    const key = 'proj:' + projectId
    if (!projectId || inFlightRef.current.has(key)) return
    const value = text && text.trim() ? text.trim() : null
    const sample = events.find(e => e.project_id === projectId)
    const prev = sample?.project?.name ?? ''
    if (!value || prev === value) return

    const rename = name => {
      setEvents(arr => arr.map(e => e.project_id === projectId ? { ...e, project: { ...e.project, name } } : e))
      setAllProjects(arr => arr.map(p => p.id === projectId ? { ...p, name } : p))
    }
    const filterWasThis = filterProject === prev
    inFlightRef.current.add(key)
    rename(value)
    if (filterWasThis) setFilterProject(value)

    const { error } = await supabase
      .from('projects')
      .update({ name: value })
      .eq('id', projectId)
    if (error) {
      console.error('project rename failed:', error)
      rename(prev)
      if (filterWasThis) setFilterProject(prev)
    }
    inFlightRef.current.delete(key)
  }

  // Save an item's note inline (List). Empty note clears to null.
  // Optimistic + rollback, re-entrancy-guarded (shares inFlightRef).
  async function updateNote(id, text) {
    if (!id || inFlightRef.current.has(id)) return
    const item = events.find(e => e.id === id)
    if (!item) return
    const value = text && text.trim() ? text : null
    if ((item.note ?? null) === value) return
    const prev = item.note

    inFlightRef.current.add(id)
    setEvents(arr => arr.map(e => e.id === id ? { ...e, note: value } : e))

    const { error } = await supabase
      .from('project_items')
      .update({ note: value })
      .eq('id', id)

    if (error) {
      setEvents(arr => arr.map(e => e.id === id ? { ...e, note: prev } : e))
      console.error('Note update failed, reverted:', error)
    }
    inFlightRef.current.delete(id)
  }

  // Chk stamp — click sets today, shift-click clears. Same optimistic +
  // rollback + re-entrancy pattern as updateNote.
  async function updateChecked(id, value) {
    if (!id || inFlightRef.current.has(id)) return
    const item = events.find(e => e.id === id)
    if (!item) return
    const prev = item.checked_at ?? null

    inFlightRef.current.add(id)
    setEvents(arr => arr.map(e => e.id === id ? { ...e, checked_at: value } : e))

    const { error } = await supabase
      .from('project_items')
      .update({ checked_at: value })
      .eq('id', id)

    if (error) {
      setEvents(arr => arr.map(e => e.id === id ? { ...e, checked_at: prev } : e))
      console.error('Chk update failed, reverted:', error)
    }
    inFlightRef.current.delete(id)
  }

  const ITEM_TYPES = ['Task', 'Milestone', 'Goal']

  // Item type (Task | Milestone | Goal) — same optimistic + rollback +
  // re-entrancy pattern as updateNote.
  async function updateItemType(id, newType) {
    if (!id || inFlightRef.current.has(id)) return
    const item = events.find(e => e.id === id)
    if (!item || (item.item_type || 'Task') === newType) return
    const prev = item.item_type

    inFlightRef.current.add(id)
    setEvents(arr => arr.map(e => e.id === id ? { ...e, item_type: newType } : e))

    const { error } = await supabase
      .from('project_items')
      .update({ item_type: newType })
      .eq('id', id)

    if (error) {
      setEvents(arr => arr.map(e => e.id === id ? { ...e, item_type: prev } : e))
      console.error('Type update failed, reverted:', error)
    }
    inFlightRef.current.delete(id)
  }

  // Item tags — TagCell hands back the full new array on every add/remove.
  async function updateItemTags(id, newTags) {
    if (!id || inFlightRef.current.has(id)) return
    const item = events.find(e => e.id === id)
    if (!item) return
    const prev = item.tags
    if (JSON.stringify(prev || []) === JSON.stringify(newTags)) return

    inFlightRef.current.add(id)
    setEvents(arr => arr.map(e => e.id === id ? { ...e, tags: newTags } : e))

    const { error } = await supabase
      .from('project_items')
      .update({ tags: newTags })
      .eq('id', id)

    if (error) {
      setEvents(arr => arr.map(e => e.id === id ? { ...e, tags: prev } : e))
      console.error('Tags update failed, reverted:', error)
    }
    inFlightRef.current.delete(id)
  }

  // Related URL (List). Optimistic + rollback, re-entrancy-guarded (shares inFlightRef).
  async function updateItemUrl(id, raw) {
    if (!id || inFlightRef.current.has(id)) return
    const item = events.find(e => e.id === id)
    if (!item) return
    const value = raw && raw.trim() ? raw.trim() : null
    if ((item.url ?? null) === value) return
    const prev = item.url

    inFlightRef.current.add(id)
    setEvents(arr => arr.map(e => e.id === id ? { ...e, url: value } : e))

    const { error } = await supabase
      .from('project_items')
      .update({ url: value })
      .eq('id', id)

    if (error) {
      setEvents(arr => arr.map(e => e.id === id ? { ...e, url: prev } : e))
      console.error('URL update failed, reverted:', error)
    }
    inFlightRef.current.delete(id)
  }

  async function commitUrl() {
    const id = urlEditId
    setUrlEditId(null)
    await updateItemUrl(id, urlDraft)
  }

  useEffect(() => {
    if (!urlEditId) return
    setUrlDraft(events.find(e => e.id === urlEditId)?.url || '')
    setTimeout(() => urlInputRef.current?.focus(), 0)
    function handleClick(e) {
      if (urlPopoverRef.current && !urlPopoverRef.current.contains(e.target)) setUrlEditId(null)
    }
    document.addEventListener('mousedown', handleClick)
    return () => document.removeEventListener('mousedown', handleClick)
  }, [urlEditId])

  // Category multi-select menu — close on outside click (same pattern as the URL popover)
  useEffect(() => {
    if (!catMenuOpen) return
    function handleClick(e) {
      if (catMenuRef.current && !catMenuRef.current.contains(e.target)) setCatMenuOpen(false)
    }
    document.addEventListener('mousedown', handleClick)
    return () => document.removeEventListener('mousedown', handleClick)
  }, [catMenuOpen])

  // ── List reorder (Priority mode) ────────────────────────────────────────────
  // The visible rows occupy a set of priority slots. Reorder the rows among
  // those SAME slots. Rows hidden by a filter keep their ranks untouched, so
  // reordering inside a client filter cannot corrupt the master ordering.
  // Permutes a SUBSET of rows among the priority slots they already occupy.
  // Rows outside `sourceRows` keep their ranks untouched. Used by the List
  // (all filtered rows) and by Day view (that one day's cards).
  async function reorderPriority(sourceRows, fromIdx, toIdx) {
    if (reorderingRef.current) return
    const rows  = [...sourceRows]
    const slots = rows.map(r => r.priority_order)   // ascending; NOT NULL by constraint
    if (slots.some(s => s == null)) {
      console.error('Reorder aborted: null priority_order in view')
      return
    }

    const [moved] = rows.splice(fromIdx, 1)
    rows.splice(toIdx, 0, moved)

    const changed = rows
      .map((row, k) => ({ row, next: slots[k] }))
      .filter(({ row, next }) => row.priority_order !== next)
    if (!changed.length) return

    reorderingRef.current = true                    // LOCK before any await
    const prev = events
    const byId = new Map(changed.map(({ row, next }) => [row.id, next]))
    setEvents(arr =>
      arr
        .map(e => (byId.has(e.id) ? { ...e, priority_order: byId.get(e.id) } : e))
        .sort((a, b) => a.priority_order - b.priority_order)
    )

    const results = await Promise.all(
      changed.map(({ row, next }) =>
        supabase.from('project_items').update({ priority_order: next }).eq('id', row.id)
      )
    )
    const failed = results.find(r => r.error)
    if (failed) {
      console.error('Priority reorder failed, reverted:', failed.error)
      setEvents(prev)
    }
    reorderingRef.current = false                   // release
  }

  function startListDrag(e, idx) {
    e.dataTransfer.effectAllowed = 'move'
    listDragFrom.current = idx
    setListDragIdx(idx)
  }
  function overListRow(e, idx) { e.preventDefault(); setListOverIdx(idx) }
  function endListDrag() {
    setListDragIdx(null); setListOverIdx(null); listDragFrom.current = null
  }
  function dropListRow(toIdx) {
    const fromIdx = listDragFrom.current
    endListDrag()
    if (fromIdx == null || fromIdx === toIdx) return
    reorderPriority(filtered, fromIdx, toIdx)
  }

  // View-aware navigation: month steps by month, week by 7 days, day by 1 day.
  function navPrev() { setCurrent(c => view === 'day' ? addDays(c, -1) : view === 'week' ? addDays(c, -7) : subMonths(c, 1)) }
  function navNext() { setCurrent(c => view === 'day' ? addDays(c, 1)  : view === 'week' ? addDays(c, 7)  : addMonths(c, 1)) }

  // Switching to Day view honors a day picked in Month/Week: adopt it as the anchor
  // date before the reset effect clears the selection. No selection → Day view keeps
  // whatever day it was already on.
  function switchView(v) {
    if (v === 'day' && selectedDay) setCurrent(selectedDay)
    setView(v)
  }

  // Draggable item card + day drop-target props — shared by Week and Day views.
  // (Month view keeps its own inline copy; unify later if card styling changes.)
  function eventCard(ev, showNote = false, rows = null, allowExpand = false) {
    const cat        = ev.project?.category
    const done       = ev.status === 'Complete'
    const isDragging = draggedId === ev.id
    const alias      = ev.project?.client?.alias || ev.project?.client?.company || ''
    const startDrag  = e => {
      e.stopPropagation()
      setDraggedId(ev.id)
      e.dataTransfer.effectAllowed = 'move'
      e.dataTransfer.setData('text/plain', ev.id)
    }
    const endDrag = () => { setDraggedId(null); setDragOverIso(null); setCardOverId(null) }
    const isExpanded = allowExpand && expandedId === ev.id

    // Card-on-card drop. stopPropagation keeps the day cell's onDrop from also
    // firing, so this handler must cover BOTH cases:
    //   same day      → reorder (priority_order)
    //   different day → reschedule onto this card's date (scheduled_date)
    // Without the cross-day branch, dropping onto an existing card in Week or
    // Month would silently do nothing.
    const dropOnCard = e => {
      e.preventDefault()
      e.stopPropagation()
      const dragged = draggedId
      const fromIdx = rows.findIndex(r => r.id === dragged)
      const toIdx   = rows.findIndex(r => r.id === ev.id)
      setCardOverId(null); setDraggedId(null); setDragOverIso(null)
      if (fromIdx < 0) {
        if (dragged && ev.scheduled_date) moveItem(dragged, ev.scheduled_date, ev.scheduled_hour ?? null)
        return
      }
      if (toIdx < 0 || fromIdx === toIdx) return
      reorderPriority(rows, fromIdx, toIdx)
    }
    const dropTargetProps = rows ? {
      onDragOver: e => {
        e.preventDefault(); e.stopPropagation()
        if (draggedId && draggedId !== ev.id && cardOverId !== ev.id) setCardOverId(ev.id)
      },
      onDragLeave: () => setCardOverId(c => (c === ev.id ? null : c)),
      onDrop: dropOnCard,
    } : {}

    // The one card. Used by Day, Week, and Month.
    return (
      <div key={ev.id}
        onDragEnd={endDrag}
        {...dropTargetProps}
        onClick={allowExpand ? (e => { e.stopPropagation(); setExpandedId(id => id === ev.id ? null : ev.id) }) : undefined}
        style={{
          display: 'flex', alignItems: 'stretch',
          marginBottom: 8, borderRadius: 6, overflow: 'hidden',
          background: done ? catColor(cat) : 'var(--bg3)',
          opacity: isDragging ? 0.4 : 1,
          // inset shadow, not a border — a border would shift the layout mid-drag
          boxShadow: cardOverId === ev.id ? 'inset 0 3px 0 0 var(--accent)' : 'none',
          cursor: allowExpand ? 'pointer' : undefined,
        }}
        title={`${ev.project?.name || ''} — ${ev.name}`}>

        <div
          draggable
          onDragStart={startDrag}
          title="Drag to reschedule"
          style={{
            flex: '0 0 18px', background: catColor(cat),
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            cursor: 'grab', userSelect: 'none',
            fontSize: 11, color: 'rgba(0,0,0,0.35)',
          }}>⠿</div>

        <div style={{ flex: 1, minWidth: 0, padding: '8px 30px 8px 12px', position: 'relative' }}>
          <div style={{
            position: 'absolute', top: 8, right: 8,
            display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 5,
          }}>
            <button
              onClick={e => { e.stopPropagation(); toggleSelect(ev.id) }}
              title={selectedIds.has(ev.id) ? 'Selected — click to deselect' : 'Select for batch date change'}
              style={{
                width: 16, height: 16, borderRadius: '50%',
                padding: 0, cursor: 'pointer',
                border: selectedIds.has(ev.id) ? 'none' : '1.5px solid var(--text3)',
                background: selectedIds.has(ev.id) ? 'var(--accent)' : 'transparent',
              }} />
            <button
              onClick={e => { e.stopPropagation(); updateItemStatus(ev.id, done ? 'Open' : 'Complete') }}
              title={done ? 'Mark open' : 'Mark complete'}
              style={{
                width: 16, height: 16, borderRadius: 4,
                padding: 0, cursor: 'pointer',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                border: done ? 'none' : '1.5px solid rgba(0,0,0,0.22)',
                background: done ? catColorDark(cat) : 'transparent',
              }}>
              <svg width="10" height="10" viewBox="0 0 24 24" fill="none"
                stroke={done ? '#fff' : 'rgba(0,0,0,0.35)'} strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round">
                <path d="M20 6 9 17l-5-5" />
              </svg>
            </button>
            <button
              onClick={e => { e.stopPropagation(); deleteItem(ev) }}
              title="Delete item"
              style={{
                background: 'none', border: 'none', cursor: 'pointer',
                padding: 0, lineHeight: 0, color: 'var(--text3)',
              }}
              onMouseEnter={e => { e.currentTarget.style.color = 'var(--red)' }}
              onMouseLeave={e => { e.currentTarget.style.color = 'var(--text3)' }}>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none"
                stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M3 6h18M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2m3 0v14a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V6" />
                <path d="M10 11v6M14 11v6" />
              </svg>
            </button>
          </div>
          {alias && (
            <div style={{
              display: 'inline-block',
              padding: '1px 8px', marginBottom: 3,
              borderRadius: 4,
              background: done ? 'var(--bg3)' : catColor(cat),
              fontSize: 12, lineHeight: 1.45, fontWeight: 500,
              color: '#000',
            }}>{alias}</div>
          )}
          <div style={{
            fontSize: 12, lineHeight: 1.45, color: 'var(--text2)',
            overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
          }}>{ev.project?.name}</div>
          {isExpanded ? (
            // Expanded (Week/Month): title becomes an inline editor. stopPropagation
            // keeps the click from collapsing the card. Bold/size inherited from wrapper.
            <div onClick={e => e.stopPropagation()} style={{
              fontSize: 13, lineHeight: 1.5, fontWeight: 700, color: 'var(--text)',
            }}>
              <EditableCell value={ev.name} onSave={text => updateItemName(ev.id, text)} />
            </div>
          ) : (
            <div style={{
              fontSize: 13, lineHeight: 1.5, fontWeight: 700, color: 'var(--text)',
              overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
            }}>{ev.name}</div>
          )}
          {isExpanded ? (
            // Expanded (Week/Month): note is editable — NoteCell shows an "Add note…"
            // placeholder when empty, so a note can be added where none exists.
            <div onClick={e => e.stopPropagation()} style={{
              fontSize: 12, lineHeight: 1.5, marginTop: 4,
            }}>
              <NoteCell value={ev.note} onSave={text => updateNote(ev.id, text)} />
            </div>
          ) : (showNote && ev.note && (
            // Day view: note stays read-only.
            <div style={{
              fontSize: 12, lineHeight: 1.5, marginTop: 2,
              color: 'var(--text2)', whiteSpace: 'pre-wrap',
            }}>{ev.note}</div>
          ))}
          {isExpanded && (
            <div onClick={e => e.stopPropagation()} style={{ marginTop: 6, display: 'flex', alignItems: 'center', gap: 6 }}>
              <input type="date"
                value={ev.scheduled_date || ''}
                onChange={e => moveItem(ev.id, e.target.value)}
                style={{
                  padding: '3px 6px', borderRadius: 6, fontSize: 12,
                  border: '1px solid var(--border)',
                  background: ev.scheduled_date ? 'var(--bg4)' : 'transparent',
                  color: ev.scheduled_date ? 'var(--text)' : 'var(--text3)',
                  cursor: 'text',
                }}
                title="Scheduled date — move this item to any date, including beyond the visible range" />
              <select
                value={ev.scheduled_hour ?? ''}
                onChange={e => moveItem(ev.id, ev.scheduled_date, e.target.value === '' ? null : Number(e.target.value))}
                disabled={!ev.scheduled_date}
                style={{
                  padding: '3px 6px', borderRadius: 6, fontSize: 12,
                  border: '1px solid var(--border)',
                  background: ev.scheduled_hour != null ? 'var(--bg4)' : 'transparent',
                  color: ev.scheduled_hour != null ? 'var(--text)' : 'var(--text3)',
                  cursor: ev.scheduled_date ? 'pointer' : 'not-allowed',
                }}
                title={ev.scheduled_date ? 'Scheduled time — top of the hour' : 'Set a date first'}>
                <option value="">Any time</option>
                {HOURS.map(h => <option key={h} value={h}>{fmtHour(h)}</option>)}
              </select>
            </div>
          )}
        </div>
      </div>
    )
  }
  function dropProps(dayIso) {
    return {
      onDragOver: e => { e.preventDefault(); if (dragOverIso !== dayIso) setDragOverIso(dayIso) },
      onDragLeave: () => { if (dragOverIso === dayIso) setDragOverIso(null) },
      onDrop: e => { e.preventDefault(); moveItem(draggedId, dayIso); setDraggedId(null); setDragOverIso(null) },
    }
  }

  // ── Hour grid (Week/Day) ──────────────────────────────────────────────
  // Visual hour bands. hour: null = any-time lane · number (0–23) = that hour.
  // dragOverIso carries a composite `${dayIso}#${hour}` key so only the hovered
  // cell highlights, not the whole column.
  const CAL_START_HOUR = 7      // first hour row shown. tweak to taste.
  const CAL_END_HOUR   = 21     // last hour row shown (inclusive).
  const HOURS = Array.from({ length: CAL_END_HOUR - CAL_START_HOUR + 1 }, (_, k) => k + CAL_START_HOUR)
  const fmtHour = h => {
    const ampm = h < 12 ? 'AM' : 'PM'
    const h12  = h % 12 === 0 ? 12 : h % 12
    return `${h12}${ampm}`
  }
  function hourDropProps(dayIso, hour) {
    const key = `${dayIso}#${hour}`
    return {
      onDragOver:  e => { e.preventDefault(); e.stopPropagation(); if (dragOverIso !== key) setDragOverIso(key) },
      onDragLeave: () => { if (dragOverIso === key) setDragOverIso(null) },
      onDrop:      e => { e.preventDefault(); e.stopPropagation(); moveItem(draggedId, dayIso, hour); setDraggedId(null); setDragOverIso(null) },
    }
  }

  useEffect(() => {
    setLoading(true)
    loadEvents()
    setSelectedDay(null)
    setExpandedId(null)
  }, [current, location.pathname, view, dateStart, dateEnd, scope, sortBy])

  async function loadEvents() {
    setLoading(true)
    // Grid views load the visible month; List loads the date-range inputs (defaults to this year).
    let rangeStart, rangeEnd
    if (view === 'list') {
      rangeStart = dateStart || format(startOfYear(current), 'yyyy-MM-dd')
      rangeEnd   = dateEnd   || format(endOfYear(current),   'yyyy-MM-dd')
    } else {
      rangeStart = format(startOfWeek(startOfMonth(current)), 'yyyy-MM-dd')
      rangeEnd   = format(endOfWeek(endOfMonth(current)),     'yyyy-MM-dd')
    }
    let query = supabase
      .from('project_items')
      .select('id, project_id, name, scheduled_date, scheduled_hour, status, work_status, is_hot, completed_date, note, priority_order, item_type, tags, checked_at, url, project:projects(name, category, project_number, client:clients(company, alias))')

    if (view === 'list' && scope === 'all') {
      // A range comparison never matches NULL, so undated items are excluded by
      // .gte/.lte. OR them back in. They ignore the date range by definition.
      query = query.or(
        `and(scheduled_date.gte.${rangeStart},scheduled_date.lte.${rangeEnd}),scheduled_date.is.null`
      )
    } else {
      query = query.gte('scheduled_date', rangeStart).lte('scheduled_date', rangeEnd)
    }

    // Grid views always order by date. List honors the sort toggle.
    const byPriority = view === 'list' && sortBy === 'priority'
    const { data, error } = byPriority
      ? await query
          .order('priority_order', { ascending: true })
          .order('scheduled_date', { ascending: true, nullsFirst: false })
      : await query
          .order('scheduled_date', { ascending: true, nullsFirst: false })
          .order('priority_order', { ascending: true })

    if (error) console.error('calendar load error:', error)
    setEvents(data || [])
    setLoading(false)
  }

  // Build grid from Sunday of first week through Saturday of last week
  const monthStart = startOfMonth(current)
  const monthEnd   = endOfMonth(current)
  const gridStart  = startOfWeek(monthStart)
  const gridEnd    = endOfWeek(monthEnd)
  const days = []
  let d = gridStart
  while (d <= gridEnd) { days.push(d); d = addDays(d, 1) }

  // Filter options derived from the loaded month (client-side, no extra queries)
  const clientOptions  = [...new Set(allProjects.map(p => p.client?.company).filter(Boolean))].sort()
  const tagOptions     = [...new Set(events.flatMap(e => e.tags || []).filter(Boolean))].sort()

  // Omit Checked (List) — an item counts as checked when its Chk stamp falls on
  // today's LOCAL date (stamps are written at local noon), so the list empties as you work.
  const todayStr   = format(new Date(), 'yyyy-MM-dd')
  const isChkToday = e => !!e.checked_at && format(new Date(e.checked_at), 'yyyy-MM-dd') === todayStr
  // Client filter is a typeahead: an exact pick from the list matches that client
  // only; partial text matches any client whose company or alias contains it.
  const clientQ     = filterClient.trim().toLowerCase()
  const clientExact = clientOptions.includes(filterClient)
  const filtered = events.filter(e => {
    if (clientQ) {
      const co = e.project?.client?.company || ''
      const al = e.project?.client?.alias || ''
      if (clientExact ? co !== filterClient
                      : !(co.toLowerCase().includes(clientQ) || al.toLowerCase().includes(clientQ))) return false
    }
    if (filterProject && !(e.project?.name || '').toLowerCase().includes(filterProject.toLowerCase())) return false
    if (filterItem    && !(e.name || '').toLowerCase().includes(filterItem.toLowerCase())) return false
    if (view === 'list' && filterNote && !(e.note || '').toLowerCase().includes(filterNote.toLowerCase())) return false
    if (filterTag     && !(e.tags || []).includes(filterTag)) return false
    if (filterCategories.length && !filterCategories.includes(e.project?.category || '')) return false
    if (filterStatus  && e.status !== filterStatus) return false
    if (view === 'list' && filterWorkStatus && (filterWorkStatus === '__none__' ? !!e.work_status : e.work_status !== filterWorkStatus)) return false
    if (filterHot     && !e.is_hot) return false
    if (filterTypes.length && !filterTypes.includes(e.item_type || 'Task')) return false
    if (view === 'list' && omitChecked && isChkToday(e)) return false
    return true
  })

  // Client sort — the hub's default order: category, then client alias, then priority.
  // Done client-side because category and alias live on joined tables, where
  // server-side .order() across nested joins gets unwieldy.
  const CATEGORY_SORT = ['primary', 'secondary', 'accounting', 'overhead', 'charity', 'personal']
  const catRank = c => { const i = CATEGORY_SORT.indexOf(c); return i === -1 ? 999 : i }
  const categoryOptions = [...new Set(events.map(e => e.project?.category).filter(Boolean))].sort((a, b) => catRank(a) - catRank(b))
  // Client-header sort — clicking the Client column: client alias, then job number
  // (numeric when both parse, else text), then date (undated first), item name, priority.
  const listRows = (view === 'list' && sortBy === 'clientNo')
    ? [...filtered].sort((a, b) => {
        const aa = (a.project?.client?.alias || a.project?.client?.company || '').toLowerCase()
        const ab = (b.project?.client?.alias || b.project?.client?.company || '').toLowerCase()
        if (aa !== ab) return aa < ab ? -1 : 1
        const ja = a.project?.project_number || ''
        const jb = b.project?.project_number || ''
        if (ja !== jb) {
          const na = parseInt(ja, 10), nb = parseInt(jb, 10)
          if (!isNaN(na) && !isNaN(nb) && na !== nb) return na - nb
          return ja < jb ? -1 : 1
        }
        if (a.scheduled_date !== b.scheduled_date) {
          if (!a.scheduled_date) return -1
          if (!b.scheduled_date) return 1
          return a.scheduled_date < b.scheduled_date ? -1 : 1
        }
        const ia = (a.name || '').toLowerCase()
        const ib = (b.name || '').toLowerCase()
        if (ia !== ib) return ia < ib ? -1 : 1
        return (a.priority_order ?? 0) - (b.priority_order ?? 0)
      })
    : (view === 'list' && sortBy === 'client')
    ? [...filtered].sort((a, b) => {
        const cr = catRank(a.project?.category) - catRank(b.project?.category)
        if (cr !== 0) return cr
        const aa = (a.project?.client?.alias || a.project?.client?.company || '').toLowerCase()
        const ab = (b.project?.client?.alias || b.project?.client?.company || '').toLowerCase()
        if (aa !== ab) return aa < ab ? -1 : 1
        const pa = (a.project?.name || '').toLowerCase()
        const pb = (b.project?.name || '').toLowerCase()
        if (pa !== pb) return pa < pb ? -1 : 1
        // Date within project — undated items float to the top: they may need
        // doing first, or can be quickly tagged to today.
        if (a.scheduled_date !== b.scheduled_date) {
          if (!a.scheduled_date) return -1
          if (!b.scheduled_date) return 1
          return a.scheduled_date < b.scheduled_date ? -1 : 1
        }
        const na = (a.name || '').toLowerCase()
        const nb = (b.name || '').toLowerCase()
        if (na !== nb) return na < nb ? -1 : 1
        return (a.priority_order ?? 0) - (b.priority_order ?? 0)
      })
    : filtered

  const anyFilterActive = filterClient || filterProject || filterItem || (view === 'list' && filterNote) || (view === 'list' && filterWorkStatus) || filterTag || filterCategories.length > 0 || filterStatus !== 'Open' || filterHot || filterTypes.length > 0 || omitChecked

  // "Random" focus (List) — collapse the found set to one picked item to break inertia.
  // Pool is the live `filtered` set, so it respects every active filter (client, Hot, status…),
  // minus anything Chk-stamped today — Random never lands on work already touched today,
  // whether or not Omit Checked is on.
  // Re-clicking re-rolls; the pick auto-releases if it leaves the found set; Clear/Show all reset it.
  const randomActive = randomProjectId != null && filtered.some(e => e.project_id === randomProjectId)
  const displayRows  = randomActive ? listRows.filter(r => r.project_id === randomProjectId) : listRows
  function handleRandom() {
    // Pick a random PROJECT from the found set (equal odds per project, not per item),
    // then show all its items in the current sort order — work the top one.
    const projectIds = [...new Set(filtered.filter(e => !isChkToday(e)).map(e => e.project_id).filter(Boolean))]
    if (!projectIds.length) return
    setRandomProjectId(projectIds[Math.floor(Math.random() * projectIds.length)])
  }

  async function handleAddItem() {
    const itemName = npItemName.trim()
    if (!itemName || !npClientId) return
    const creatingProject = npProjectSel === '__new__'
    const newProjName = npNewProjName.trim()
    if (creatingProject ? !newProjName : !npProjectSel) return

    let project
    if (creatingProject) {
      const nums = allProjects.map(p => parseInt(p.project_number, 10)).filter(n => !isNaN(n))
      const nextNumber = nums.length ? String(Math.max(...nums) + 1) : '1000'
      const { data, error } = await supabase
        .from('projects')
        .insert({
          name:           newProjName,
          client_id:      npClientId,
          project_number: nextNumber,
          category:       'primary',
          priority:       'Normal',
          proof_status:   'Open',
          inv_status:     'Open',
          collect_status: 'Open',
        })
        .select('id, name, category, project_number, client_id, client:clients(company, alias)')
        .single()
      if (error) { console.error('project insert failed:', error); return }
      project = data
      setAllProjects(prev => [...prev, data])
    } else {
      project = allProjects.find(p => p.id === npProjectSel)
      if (!project) return
    }

    // item_number continues the project's sequence — mirrors Projects.jsx addProjectItem.
    // priority_order is assigned by the DB trigger; scheduled_date stays null (unscheduled).
    const { count } = await supabase
      .from('project_items')
      .select('id', { count: 'exact', head: true })
      .eq('project_id', project.id)
    const itemNumber = String((count || 0) + 1).padStart(2, '0')

    const { error: itemError } = await supabase
      .from('project_items')
      .insert({ project_id: project.id, item_number: itemNumber, name: itemName, status: 'Open', scheduled_date: npDate || null })
    if (itemError) { console.error('item insert failed:', itemError); return }

    // Inset stays open for rapid entry — item name clears, everything else is sticky.
    // After creating a new project, the select switches to it for subsequent saves.
    setNpItemName('')
    if (creatingProject) { setNpProjectSel(project.id); setNpNewProjName('') }
    // Keep the current filtered view — don't hijack it to the new item's project.
    loadEvents()
  }

  function clearFilters() {
    setFilterClient(''); setFilterProject(''); setFilterItem(''); setFilterNote(''); setFilterTag(''); setFilterCategories([]); setFilterStatus('Open'); setFilterWorkStatus(''); setFilterHot(false); setFilterTypes([]); setRandomProjectId(null)
    setDateStart(''); setDateEnd(''); setOmitChecked(false)
  }

  // Add Item opener — shared by the desktop button and the mobile Add Item tab.
  function openAddItem() {
    const cur = clients.find(c => c.company === filterClient)
    setNpClientId(cur?.id || '')
    const curProj = cur && filterProject
      ? allProjects.find(p => p.client_id === cur.id && p.name === filterProject)
      : null
    setNpProjectSel(curProj?.id || '')
    setShowAddItem(true)
  }

  // Mobile tab bar (Menu / Filter / Add Item) — only visible at the mobile breakpoint.
  const mtab = (active) => ({
    padding: '5px 12px', borderRadius: 6, fontSize: 13, fontWeight: 600, cursor: 'pointer',
    border: `1px solid ${active ? 'var(--accent)' : 'var(--border)'}`,
    background: active ? 'var(--accent)' : 'transparent',
    color: active ? '#fff' : 'var(--text2)',
  })

  const filterCtrl = {
    padding: '6px 12px', borderRadius: 8, fontSize: 13,
    border: '1px solid var(--border)', background: 'var(--bg2)',
    color: 'var(--text2)', cursor: 'pointer', outline: 'none',
  }

  function eventsOnDay(day) {
    const iso = format(day, 'yyyy-MM-dd')
    return filtered.filter(e => e.scheduled_date === iso)
  }

  const today            = new Date()
  const selectedEvents   = selectedDay ? eventsOnDay(selectedDay) : []
  const viewTitle = view === 'day'
    ? format(current, 'EEE, MMM d, yyyy')
    : view === 'week'
      ? `${format(startOfWeek(current), 'MMM d')} – ${format(endOfWeek(current), 'MMM d, yyyy')}`
      : format(current, 'MMMM yyyy')

  // ── Delete ────────────────────────────────────────────────────────────
  async function deleteItem(ev) {
    const proofCount = await getItemProofCount(ev.id)
    const warning = proofCount > 0
      ? `\n\nThis will also permanently delete ${proofCount} proof${proofCount === 1 ? '' : 's'}, their comments, and any uploaded images.`
      : ''
    if (!window.confirm(`Delete "${ev.name}"?${warning}\n\nThis cannot be undone.`)) return

    const prev = events
    setEvents(arr => arr.filter(e => e.id !== ev.id))   // optimistic
    const { error } = await deleteItemCascade(ev.id)
    if (error) {
      console.error('Delete failed, reverted:', error)
      setEvents(prev)
    }
  }

  return (
    <div className="fade-in">
      {/* Mobile drawers — same breakpoint as the nav drawer in styles.css. On desktop
          .cal-menu is display:contents, so the toggles lay out exactly as before. */}
      <style>{`
        .cal-mtabs { display: none; }
        .cal-menu { display: contents; }
        .cal-list-cards { display: none; }
        @media (max-width: 768px), (max-height: 500px) and (pointer: coarse) {
          /* Topbar: white 58px title row, grey below it so the open Menu block sits on the
             page background like the Add Item block. The 1px gradient stop is the border. */
          .cal-topbar {
            flex-wrap: wrap; height: auto; min-height: 58px; row-gap: 0; align-content: flex-start;
            column-gap: 8px; padding-right: 12px; border-bottom: none;
            background: linear-gradient(to bottom, var(--bg2) 0 57px, var(--border) 57px 58px, var(--bg) 58px);
          }
          .cal-crumb { display: flex; align-items: center; min-height: 58px; }
          .cal-crumb .breadcrumb-link, .cal-crumb .breadcrumb-sep { display: none; }
          .cal-mtabs { display: flex; align-items: center; gap: 6px; min-height: 58px; }
          .cal-add-desktop { display: none !important; }
          .cal-menu { display: none; }
          /* Menu block — same card as the Add Item block (16px from the page edges).
             Margins offset the topbar's 60px left / 12px right padding. */
          .cal-menu.open {
            display: flex; flex-direction: column; align-items: flex-start; gap: 10px;
            box-sizing: border-box; flex-basis: calc(100% + 40px);
            margin: 12px 4px 0 -44px; padding: 12px 16px;
            background: var(--bg2); border: 1px solid var(--border); border-radius: 12px;
            max-height: 60vh; max-height: 60dvh; overflow-y: auto;
          }
          .cal-menu.open > div:empty { display: none; }
          .cal-menu.open > * { margin-left: 0 !important; }
          .cal-filters { display: none !important; }
          /* Filter block — same card as the Add Item block; fields go full width */
          .cal-filters.open {
            display: flex !important; flex-direction: column; align-items: stretch !important;
            margin: 12px 16px 0 !important; padding: 12px 16px !important;
            background: var(--bg2); border: 1px solid var(--border); border-radius: 12px;
          }
          .cal-filters.open > input, .cal-filters.open > select { width: 100%; box-sizing: border-box; min-width: 0 !important; }
          .cal-filters.open > button { align-self: flex-start; padding-left: 0 !important; }
          .cal-additem { flex-direction: column; align-items: flex-start !important; margin: 12px 16px 0 !important; }
          .cal-additem > input, .cal-additem > select { flex: 0 0 auto !important; width: 100%; min-width: 0 !important; }
          /* List view — swap the wide table for stacked Day-view cards */
          .cal-list-table { display: none; }
          .cal-list-cards { display: block; }
        }
      `}</style>
      <div className="topbar cal-topbar">
        {/* Plain wrapper: .breadcrumb's flex:1 only applies as a direct child of the
            flex topbar, so this div keeps the title compact and the toggles flush left */}
        <div className="cal-crumb">
          <Breadcrumb segments={[
            { label: 'Dashboard', onClick: () => navigate('/') },
            { label: 'Calendar' },
          ]} />
        </div>

        {/* Mobile tabs — each toggles its drawer; one drawer open at a time */}
        <div className="cal-mtabs">
          <button style={mtab(mobilePanel === 'menu')}
            onClick={() => { setShowAddItem(false); setMobilePanel(p => p === 'menu' ? null : 'menu') }}>
            Menu
          </button>
          <button style={mtab(mobilePanel === 'filter')}
            onClick={() => { setShowAddItem(false); setMobilePanel(p => p === 'filter' ? null : 'filter') }}>
            Filter{anyFilterActive ? ' •' : ''}
          </button>
          <button style={mtab(showAddItem)}
            onClick={() => { if (showAddItem) { setShowAddItem(false) } else { setMobilePanel(null); openAddItem() } }}>
            Add Item
          </button>
        </div>

        <div className={`cal-menu${mobilePanel === 'menu' ? ' open' : ''}`}>
        {/* View toggle */}
        <div style={{ display: 'flex', gap: 4, marginLeft: 12 }}>
          {[['list','List'],['day','Day'],['week','Week'],['month','Month']].map(([v, label]) => (
            <button key={v} onClick={() => switchView(v)}
              style={{
                padding: '4px 11px', borderRadius: 6, fontSize: 13, fontWeight: 600, cursor: 'pointer',
                border: '1px solid var(--border)',
                background: view === v ? 'var(--bg4)' : 'transparent',
                color: view === v ? 'var(--text)' : 'var(--text2)',
              }}>
              {label}
            </button>
          ))}
        </div>

        {/* ToDo hub shortcut — active exactly when filters equal the hub state */}
        {view === 'list' && (
          <>
            <div style={{ width: 1, height: 22, background: 'var(--border)', margin: '0 4px' }} />
            <button
              onClick={() => {
                if (filterProject === TODO_PROJECT && !filterClient) { setFilterProject('') }
                else { setFilterClient(''); setFilterProject(TODO_PROJECT) }
              }}
              style={{
                padding: '4px 11px', borderRadius: 6, fontSize: 13, fontWeight: 600, cursor: 'pointer',
                border: '1px solid var(--border)',
                background: (filterProject === TODO_PROJECT && !filterClient) ? 'var(--bg4)' : 'transparent',
                color: (filterProject === TODO_PROJECT && !filterClient) ? 'var(--text)' : 'var(--text2)',
              }}>
              ToDo
            </button>
          </>
        )}

        {/* Sort toggle — List only. Drag-to-reorder is enabled in Priority mode. */}
        {view === 'list' && (
          <>
            <div style={{ width: 1, height: 22, background: 'var(--border)', margin: '0 4px' }} />
            <div style={{ display: 'flex', gap: 4 }}>
              {[['priority','Priority'],['date','Date'],['client','Client']].map(([s, label]) => (
                <button key={s} onClick={() => setSortBy(s)}
                  style={{
                    padding: '4px 11px', borderRadius: 6, fontSize: 13, fontWeight: 600, cursor: 'pointer',
                    border: '1px solid var(--border)',
                    background: sortBy === s ? 'var(--bg4)' : 'transparent',
                    color: sortBy === s ? 'var(--text)' : 'var(--text2)',
                  }}>
                  {label}
                </button>
              ))}
            </div>
          </>
        )}

        {/* Scope toggle — List only. Grid views have no cell for an undated item. */}
        {view === 'list' && (
          <>
            <div style={{ width: 1, height: 22, background: 'var(--border)', margin: '0 4px' }} />
            <div style={{ display: 'flex', gap: 4 }}>
              {[['all','All'],['scheduled','Scheduled']].map(([s, label]) => (
                <button key={s} onClick={() => setScope(s)}
                  style={{
                    padding: '4px 11px', borderRadius: 6, fontSize: 13, fontWeight: 600, cursor: 'pointer',
                    border: '1px solid var(--border)',
                    background: scope === s ? 'var(--bg4)' : 'transparent',
                    color: scope === s ? 'var(--text)' : 'var(--text2)',
                  }}>
                  {label}
                </button>
              ))}
            </div>
          </>
        )}

        {/* Status toggle — all views. Drives the same filterStatus the filter logic
            already uses, so clearFilters and anyFilterActive work untouched. */}
        <div style={{ width: 1, height: 22, background: 'var(--border)', margin: '0 4px' }} />
        <div style={{ display: 'flex', gap: 4 }}>
          {[['','All'],['Open','Open'],['Complete','Complete']].map(([s, label]) => (
            <button key={label} onClick={() => setFilterStatus(s)}
              style={{
                padding: '4px 11px', borderRadius: 6, fontSize: 13, fontWeight: 600, cursor: 'pointer',
                border: '1px solid var(--border)',
                background: filterStatus === s ? 'var(--bg4)' : 'transparent',
                color: filterStatus === s ? 'var(--text)' : 'var(--text2)',
              }}>
              {label}
            </button>
          ))}
        </div>

        {/* Type toggle — all views. Multi-select: each button toggles independently;
            none active = show all types. Milestones+Goals = the planning skeleton. */}
        <div style={{ width: 1, height: 22, background: 'var(--border)', margin: '0 4px' }} />
        <div style={{ display: 'flex', gap: 4 }}>
          {[['Task','Tasks'],['Milestone','Milestones'],['Goal','Goals']].map(([t, label]) => {
            const active = filterTypes.includes(t)
            return (
              <button key={label}
                onClick={() => setFilterTypes(cur => cur.includes(t) ? cur.filter(x => x !== t) : [...cur, t])}
                style={{
                  padding: '4px 11px', borderRadius: 6, fontSize: 13, fontWeight: 600, cursor: 'pointer',
                  border: '1px solid var(--border)',
                  background: active ? 'var(--bg4)' : 'transparent',
                  color: active ? 'var(--text)' : 'var(--text2)',
                }}>
                {label}
              </button>
            )
          })}
        </div>

        {/* Hot filter — additive toggle. ANDs with the status/type filters through the same
            `filtered` predicate; clearFilters and anyFilterActive include it. */}
        <div style={{ width: 1, height: 22, background: 'var(--border)', margin: '0 4px' }} />
        <button onClick={() => setFilterHot(v => !v)}
          style={{
            padding: '4px 11px', borderRadius: 6, fontSize: 13, fontWeight: 600, cursor: 'pointer',
            border: '1px solid var(--border)',
            background: filterHot ? '#e05252' : 'transparent',
            color: filterHot ? '#fff' : 'var(--text2)',
          }}>
          Hot
        </button>

        {/* Random (List only) — collapse the found set to one item; re-click to re-roll. */}
        {view === 'list' && (
          <div style={{ marginLeft: 'auto', display: 'flex', gap: 4 }}>
            {randomActive && (
              <button onClick={() => setRandomProjectId(null)}
                title="Back to the full found set"
                style={{
                  padding: '4px 11px', borderRadius: 6, fontSize: 13, fontWeight: 600, cursor: 'pointer',
                  border: '1px solid var(--border)', background: 'transparent', color: 'var(--text2)',
                }}>
                Show all
              </button>
            )}
            <button onClick={handleRandom}
              style={{
                padding: '4px 11px', borderRadius: 6, fontSize: 13, fontWeight: 600, cursor: 'pointer',
                border: '1px solid var(--border)',
                background: randomActive ? 'var(--accent)' : 'transparent',
                color: randomActive ? '#fff' : 'var(--text2)',
              }}>
              {randomActive ? 'Re-roll' : 'Random'}
            </button>
          </div>
        )}

        {/* Date navigation (view-aware) — hidden in List; date inputs drive that view */}
        {view !== 'list' && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginLeft: 'auto' }}>
          <button className="btn btn-ghost btn-sm" onClick={navPrev}>←</button>
          <span style={{
            fontSize: 14, fontWeight: 600, color: 'var(--text)',
            minWidth: 190, textAlign: 'center',
          }}>
            {viewTitle}
          </span>
          <button className="btn btn-ghost btn-sm" onClick={navNext}>→</button>
          <button className="btn btn-ghost btn-sm" onClick={() => setCurrent(new Date())}>Today</button>
        </div>
        )}

        {/* Add Item — all views. Opens preloaded with the current drill context. In List it
            sits right after Random (which carries marginLeft:auto); in Day/Week/Month it sits
            right after the date nav (which carries marginLeft:auto) — so no auto-margin of its own. */}
        </div>{/* /cal-menu */}

        <button className="btn btn-primary cal-add-desktop" onClick={openAddItem}>
          Add Item
        </button>
      </div>

      {/* Filter bar — attribute filters, stack as AND. Date range lives in List view. */}
      <div className={`cal-filters${mobilePanel === 'filter' ? ' open' : ''}`} style={{
        display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap',
        padding: '10px 28px', marginBottom: 4,
      }}>
        <input value={filterClient} list="cal-client-options" placeholder="Client"
          onChange={e => { setFilterClient(e.target.value); setFilterProject('') }}
          onKeyDown={e => { if (e.key === 'Escape') { setFilterClient(''); setFilterProject('') } }}
          style={{ ...filterCtrl, borderColor: filterClient ? 'var(--accent)' : 'var(--border)', cursor: 'text', minWidth: 160 }} />
        <datalist id="cal-client-options">
          {clientOptions.map(c => <option key={c} value={c} />)}
        </datalist>

        <input value={filterProject} onChange={e => setFilterProject(e.target.value)} placeholder="Project"
          style={{ ...filterCtrl, borderColor: filterProject ? 'var(--accent)' : 'var(--border)', cursor: 'text', minWidth: 120 }} />

        <input value={filterItem} onChange={e => setFilterItem(e.target.value)} placeholder="Item"
          style={{ ...filterCtrl, borderColor: filterItem ? 'var(--accent)' : 'var(--border)', cursor: 'text', minWidth: 120 }} />

        {/* Note search — List only (the Note column only shows there). Partial, case-insensitive. */}
        {view === 'list' && (
          <input value={filterNote} onChange={e => setFilterNote(e.target.value)} placeholder="Note"
            style={{ ...filterCtrl, borderColor: filterNote ? 'var(--accent)' : 'var(--border)', cursor: 'text', minWidth: 120 }} />
        )}

        {/* Work status filter — List only (the dropdown lives in the List Status column). */}
        {view === 'list' && (
          <select value={filterWorkStatus} onChange={e => setFilterWorkStatus(e.target.value)}
            style={{ ...filterCtrl, borderColor: filterWorkStatus ? 'var(--accent)' : 'var(--border)' }}>
            <option value="">Status</option>
            {WORK_STATUSES.map(s => <option key={s} value={s}>{s}</option>)}
            <option value="__none__">No status set</option>
          </select>
        )}

        {/* Category — multi-select checkbox menu; checked categories stack as OR */}
        <div ref={catMenuRef} style={{ position: 'relative' }}>
          <button type="button" onClick={() => setCatMenuOpen(o => !o)}
            style={{ ...filterCtrl, borderColor: filterCategories.length ? 'var(--accent)' : 'var(--border)' }}>
            {filterCategories.length === 0 ? 'Category'
              : filterCategories.length === 1 ? filterCategories[0].charAt(0).toUpperCase() + filterCategories[0].slice(1)
              : `Category (${filterCategories.length})`} ▾
          </button>
          {catMenuOpen && (
            <div style={{
              position: 'absolute', top: 'calc(100% + 4px)', left: 0, zIndex: 50, minWidth: 170,
              background: 'var(--bg2)', border: '1px solid var(--border)', borderRadius: 8,
              boxShadow: '0 6px 20px rgba(0,0,0,0.12)', padding: 6,
            }}>
              {categoryOptions.map(c => (
                <label key={c} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '5px 8px', fontSize: 13, color: 'var(--text2)', cursor: 'pointer', borderRadius: 6 }}>
                  <input type="checkbox" checked={filterCategories.includes(c)}
                    onChange={() => setFilterCategories(prev => prev.includes(c) ? prev.filter(x => x !== c) : [...prev, c])} />
                  {c.charAt(0).toUpperCase() + c.slice(1)}
                </label>
              ))}
              {filterCategories.length > 0 && (
                <button type="button" onClick={() => setFilterCategories([])}
                  style={{ display: 'block', width: '100%', textAlign: 'left', marginTop: 4, padding: '5px 8px', fontSize: 12, color: 'var(--text3)', background: 'transparent', border: 'none', borderTop: '1px solid var(--border)', cursor: 'pointer' }}>
                  Clear categories
                </button>
              )}
            </div>
          )}
        </div>

        <select value={filterTag} onChange={e => setFilterTag(e.target.value)}
          style={{ ...filterCtrl, borderColor: filterTag ? 'var(--accent)' : 'var(--border)' }}>
          <option value="">Tags</option>
          {tagOptions.map(t => <option key={t} value={t}>{t}</option>)}
        </select>

        {view === 'list' && (
          <>
            <input type="date" value={dateStart} onChange={e => setDateStart(e.target.value)}
              style={{ ...filterCtrl, cursor: 'text' }} title="Date start" />
            <input type="date" value={dateEnd} onChange={e => setDateEnd(e.target.value)}
              style={{ ...filterCtrl, cursor: 'text' }} title="Date end" />
            <button onClick={() => setOmitChecked(v => !v)}
              title="Hide items Chk-stamped today — check them all to empty the list"
              style={{
                ...filterCtrl, fontWeight: 600,
                borderColor: omitChecked ? 'var(--accent)' : 'var(--border)',
                background:  omitChecked ? 'var(--accent)' : 'var(--bg2)',
                color:       omitChecked ? '#fff' : 'var(--text2)',
              }}>
              Omit Checked{omitChecked ? ` (${events.filter(isChkToday).length})` : ''}
            </button>
          </>
        )}

        <button onClick={clearFilters}
          style={{ ...filterCtrl, color: 'var(--text3)', cursor: 'pointer', border: 'none', background: 'transparent' }}>
          Clear
        </button>
      </div>

      {/* Add Item inset — a horizontal pre-row above the table */}
      {showAddItem && (
        <div className="cal-additem" style={{
          display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap',
          margin: '12px 28px 0', padding: '12px 16px',
          background: 'var(--bg2)', border: '1px solid var(--border)', borderRadius: 12,
        }}
          onKeyDown={e => { if (e.key === 'Escape') setShowAddItem(false) }}>
          <input type="date" value={npDate} onChange={e => setNpDate(e.target.value)}
            style={{ padding: '6px 10px', borderRadius: 8, border: '1px solid var(--border)', background: 'var(--bg)', fontSize: 13 }} />
          <select value={npClientId}
            onChange={e => { setNpClientId(e.target.value); setNpProjectSel('') }}
            style={{ flex: '1 1 160px', minWidth: 140, padding: '6px 10px', borderRadius: 8, border: '1px solid var(--border)', background: 'var(--bg)', fontSize: 13 }}>
            <option value="">Client</option>
            {clients.map(c => <option key={c.id} value={c.id}>{c.company}</option>)}
          </select>
          <select value={npProjectSel} onChange={e => setNpProjectSel(e.target.value)}
            disabled={!npClientId}
            style={{ flex: '1 1 160px', minWidth: 140, padding: '6px 10px', borderRadius: 8, border: '1px solid var(--border)', background: 'var(--bg)', fontSize: 13 }}>
            <option value="">Project Name</option>
            {allProjects
              .filter(p => p.client_id === npClientId)
              .sort((a, b) => a.name.localeCompare(b.name))
              .map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
            <option value="__new__">+ New project…</option>
          </select>
          {npProjectSel === '__new__' && (
            <input value={npNewProjName} onChange={e => setNpNewProjName(e.target.value)}
              placeholder="New project name" autoFocus
              style={{ flex: '1 1 160px', minWidth: 140, padding: '6px 10px', borderRadius: 8, border: '1px solid var(--border)', background: 'var(--bg)', fontSize: 13, boxSizing: 'border-box' }} />
          )}
          <input value={npItemName} onChange={e => setNpItemName(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter') handleAddItem() }}
            placeholder="Item" autoFocus
            style={{ flex: '2 1 200px', minWidth: 160, padding: '6px 10px', borderRadius: 8, border: '1px solid var(--border)', background: 'var(--bg)', fontSize: 13, boxSizing: 'border-box' }} />
          <button className="btn btn-primary" onClick={handleAddItem}
            disabled={!npItemName.trim() || !npClientId
              || (npProjectSel === '__new__' ? !npNewProjName.trim() : !npProjectSel)}>
            Save
          </button>
        </div>
      )}

      <div className="page-content">

        {selectedIds.size > 0 && (
          <div style={{
            display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap',
            padding: '10px 14px', marginBottom: 10, borderRadius: 10,
            background: 'var(--bg3)', border: '1px solid var(--border)',
          }}>
            <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--text)' }}>
              {selectedIds.size} selected
            </span>
            <input type="date" value={batchDate} onChange={e => setBatchDate(e.target.value)}
              style={{
                padding: '5px 8px', borderRadius: 6, fontSize: 13,
                border: '1px solid var(--border)', background: 'var(--bg4)', color: 'var(--text)', cursor: 'text',
              }}
              title="Date to apply to every selected item — leave blank to send them to the backlog" />
            <button onClick={applyBatchDate}
              style={{
                padding: '6px 16px', borderRadius: 6, fontSize: 13, fontWeight: 600,
                border: 'none', cursor: 'pointer', background: 'var(--accent)', color: '#fff',
              }}>
              Apply
            </button>
            <select value={batchHour} onChange={e => setBatchHour(e.target.value)}
              style={{
                padding: '5px 8px', borderRadius: 6, fontSize: 13,
                border: '1px solid var(--border)', background: 'var(--bg4)', color: 'var(--text)', cursor: 'pointer',
              }}
              title="Time to apply to every selected item">
              <option value="">Time…</option>
              {HOURS.map(h => <option key={h} value={h}>{fmtHour(h)}</option>)}
            </select>
            <button onClick={() => { if (batchHour !== '') applyBatchHour(Number(batchHour)) }}
              style={{
                padding: '6px 16px', borderRadius: 6, fontSize: 13, fontWeight: 600,
                border: 'none', cursor: 'pointer', background: 'var(--accent)', color: '#fff',
              }}>
              Apply time
            </button>
            <button onClick={() => applyBatchHour(null)}
              style={{
                padding: '6px 12px', borderRadius: 6, fontSize: 13,
                border: '1px solid var(--border)', cursor: 'pointer', background: 'var(--bg4)', color: 'var(--text2)',
              }}>
              Clear time
            </button>
            <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--text)', marginLeft: 6 }}>Checked</span>
            <input type="date" value={batchChk} onChange={e => setBatchChk(e.target.value)}
              style={{
                padding: '5px 8px', borderRadius: 6, fontSize: 13,
                border: '1px solid var(--border)', background: 'var(--bg4)', color: 'var(--text)', cursor: 'text',
              }}
              title="Chk date to stamp on every selected item" />
            <button onClick={() => applyBatchChecked()}
              style={{
                padding: '6px 16px', borderRadius: 6, fontSize: 13, fontWeight: 600,
                border: 'none', cursor: 'pointer', background: 'var(--accent)', color: '#fff',
              }}>
              Apply
            </button>
            <button onClick={() => applyBatchChecked(true)}
              title="Remove the Chk date from every selected item"
              style={{
                padding: '6px 12px', borderRadius: 6, fontSize: 13,
                border: '1px solid var(--border)', cursor: 'pointer', background: 'var(--bg4)', color: 'var(--text2)',
              }}>
              Clear checked
            </button>
            <button onClick={() => setSelectedIds(new Set())}
              style={{
                padding: '6px 12px', borderRadius: 6, fontSize: 13,
                border: 'none', cursor: 'pointer', background: 'transparent', color: 'var(--text3)',
              }}>
              Clear selection
            </button>
          </div>
        )}

        {view === 'month' && (
        <div className="card">
          {/* Day-of-week headers */}
          <div style={{
            display: 'grid', gridTemplateColumns: 'repeat(7,1fr)',
            background: 'var(--bg3)', borderBottom: '1px solid var(--border)',
          }}>
            {['Sun','Mon','Tue','Wed','Thu','Fri','Sat'].map(day => (
              <div key={day} style={{
                padding: '8px 10px', fontSize: 11, fontWeight: 600,
                letterSpacing: '0.06em', textTransform: 'uppercase',
                color: 'var(--text3)', textAlign: 'center',
              }}>
                {day}
              </div>
            ))}
          </div>

          {/* Calendar cells */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7,1fr)' }}>
            {days.map((day, i) => {
              const dayEvents   = eventsOnDay(day)
              const inMonth     = isSameMonth(day, current)
              const isToday     = isSameDay(day, today)
              const isSelected  = selectedDay && isSameDay(day, selectedDay)
              const hasBorderR  = (i + 1) % 7 !== 0
              const hasBorderB  = i < days.length - 7

              const dayIso    = format(day, 'yyyy-MM-dd')
              const isDragOver = dragOverIso === dayIso
              return (
                <div
                  key={i}
                  onClick={() => setSelectedDay(isSelected ? null : day)}
                  onDragOver={e => { e.preventDefault(); if (dragOverIso !== dayIso) setDragOverIso(dayIso) }}
                  onDragLeave={e => { if (dragOverIso === dayIso) setDragOverIso(null) }}
                  onDrop={e => {
                    e.preventDefault()
                    moveItem(draggedId, dayIso)
                    setDraggedId(null)
                    setDragOverIso(null)
                  }}
                  style={{
                    minHeight: 130, padding: '8px 6px',
                    borderRight:  hasBorderR ? '1px solid var(--border)' : 'none',
                    borderBottom: hasBorderB ? '1px solid var(--border)' : 'none',
                    borderLeft:   isSelected ? '2px solid var(--accent)' : '2px solid transparent',
                    background: isDragOver
                      ? 'var(--accent-glow)'
                      : isToday
                        ? 'var(--accent-glow)'
                        : isSelected ? 'var(--bg3)' : 'var(--bg2)',
                    outline: isDragOver ? '2px dashed var(--accent)' : 'none',
                    outlineOffset: -2,
                    opacity: inMonth ? 1 : 0.35,
                    cursor: 'pointer',
                    transition: 'background 0.1s',
                  }}
                >
                  {/* Date number */}
                  <div style={{ marginBottom: 4, textAlign: 'right', paddingRight: 2 }}>
                    <span style={{
                      display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                      width: 22, height: 22, borderRadius: '50%',
                      background: isToday ? 'var(--accent)' : 'transparent',
                      fontSize: 12,
                      fontWeight: isToday ? 700 : isSameDay(day, selectedDay || 0) ? 600 : 400,
                      color: isToday ? '#fff' : 'var(--text2)',
                    }}>
                      {format(day, 'd')}
                    </span>
                  </div>

                  {/* Event cards — same component as Day/Week, no note */}
                  {dayEvents.map(ev => eventCard(ev, false, dayEvents, true))}
                </div>
              )
            })}
          </div>
        </div>
        )}

        {view === 'week' && (() => {
          const weekDays = Array.from({ length: 7 }, (_, k) => addDays(startOfWeek(current), k))
          const cellBase = {
            minHeight: 44, padding: 4,
            borderTop: '1px solid var(--border)', borderLeft: '1px solid var(--border)',
          }
          const gutter = {
            fontSize: 11, color: 'var(--text3)', textAlign: 'right',
            padding: '6px 8px', borderTop: '1px solid var(--border)',
          }
          // One day/hour cell. hour null = any-time lane.
          const dayCell = (day, hour, extraBg) => {
            const dayIso = format(day, 'yyyy-MM-dd')
            const cells  = eventsOnDay(day).filter(e => hour === null ? e.scheduled_hour == null : e.scheduled_hour === hour)
            const isOver = dragOverIso === `${dayIso}#${hour}`
            return (
              <div key={`${hour}-${dayIso}`} {...hourDropProps(dayIso, hour)}
                style={{
                  ...cellBase,
                  background: isOver ? 'var(--accent-glow)' : (extraBg || 'var(--bg2)'),
                  outline: isOver ? '2px dashed var(--accent)' : 'none', outlineOffset: -2,
                }}>
                {cells.map(ev => eventCard(ev, false, cells, true))}
              </div>
            )
          }
          return (
            <div className="card" style={{ overflow: 'auto' }}>
              <div style={{ display: 'grid', gridTemplateColumns: '52px repeat(7,1fr)' }}>
                {/* header row: empty corner + 7 day headers */}
                <div style={{ borderBottom: '1px solid var(--border)' }} />
                {weekDays.map((day, i) => {
                  const isSel = selectedDay && isSameDay(day, selectedDay)
                  return (
                    <div key={`hdr-${i}`}
                      onClick={() => setSelectedDay(isSel ? null : day)}
                      title="Click to select · then hit Day to open it"
                      style={{
                        textAlign: 'center', padding: '8px 4px', fontSize: 12, fontWeight: 600, cursor: 'pointer',
                        borderBottom: '1px solid var(--border)', borderLeft: '1px solid var(--border)',
                        background: isSel ? 'var(--accent-glow)' : 'transparent',
                        color: isSameDay(day, today) ? 'var(--accent)' : 'var(--text2)',
                      }}>{format(day, 'EEE d')}</div>
                  )
                })}

                {/* any-time lane */}
                <div style={{ ...gutter, color: 'var(--text2)' }}>Any time</div>
                {weekDays.map(day => dayCell(day, null, 'var(--bg3)'))}

                {/* hour rows — gutter label + 7 cells, flattened so every cell is a direct grid child */}
                {HOURS.flatMap(h => [
                  <div key={`gut-${h}`} style={gutter}>{fmtHour(h)}</div>,
                  ...weekDays.map(day => dayCell(day, h)),
                ])}
              </div>
            </div>
          )
        })()}

        {view === 'day' && (() => {
          const day = current
          const cellBase = {
            minHeight: 52, padding: 6,
            borderTop: '1px solid var(--border)', borderLeft: '1px solid var(--border)',
          }
          const gutter = {
            fontSize: 11, color: 'var(--text3)', textAlign: 'right',
            padding: '8px 10px', borderTop: '1px solid var(--border)',
          }
          // One hour cell for the single day column. hour null = any-time lane.
          const dayCell = (hour, extraBg) => {
            const dayIso = format(day, 'yyyy-MM-dd')
            const cells  = eventsOnDay(day).filter(e => hour === null ? e.scheduled_hour == null : e.scheduled_hour === hour)
            const isOver = dragOverIso === `${dayIso}#${hour}`
            return (
              <div key={`${hour}-${dayIso}`} {...hourDropProps(dayIso, hour)}
                style={{
                  ...cellBase,
                  background: isOver ? 'var(--accent-glow)' : (extraBg || 'var(--bg2)'),
                  outline: isOver ? '2px dashed var(--accent)' : 'none', outlineOffset: -2,
                }}>
                {cells.map(ev => eventCard(ev, false, cells, true))}
              </div>
            )
          }
          return (
            <div className="card" style={{ overflow: 'auto' }}>
              <div style={{ padding: '12px 16px', textAlign: 'center', fontSize: 15, fontWeight: 700, borderBottom: '1px solid var(--border)', background: 'var(--bg3)' }}>
                {format(current, 'EEEE, MMMM d')}
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '52px 1fr' }}>
                {/* any-time lane */}
                <div style={{ ...gutter, color: 'var(--text2)' }}>Any time</div>
                {dayCell(null, 'var(--bg3)')}

                {/* hour rows — gutter label + one cell, flattened as direct grid children */}
                {HOURS.flatMap(h => [
                  <div key={`gut-${h}`} style={gutter}>{fmtHour(h)}</div>,
                  dayCell(h),
                ])}
              </div>
            </div>
          )
        })()}

        {/* List — mobile: stacked Day-view cards (shown only at the mobile breakpoint).
            Reorder rows passed only in Priority sort, matching the table's drag rule. */}
        {view === 'list' && (
          <div className="card cal-list-cards" style={{ padding: 8 }}>
            {displayRows.length === 0 ? (
              <div style={{ padding: 24, textAlign: 'center', color: 'var(--text3)', fontSize: 13 }}>
                {scope === 'all' ? 'No items match these filters.' : 'No items in this range.'}
              </div>
            ) : displayRows.map((ev, idx) => (
              // Date gutter, like Day view's hour gutter. An invisible native date input
              // covers the gutter, so tapping it opens the phone's date picker.
              // Clearing the date sends the item to the unscheduled backlog (same as the table).
              <div key={ev.id} style={{
                display: 'grid', gridTemplateColumns: '48px 1fr', alignItems: 'center',
                paddingTop: 8, borderTop: idx === 0 ? 'none' : '1px solid var(--border)',
              }}>
                <div style={{
                  position: 'relative', alignSelf: 'stretch', marginBottom: 8,
                  display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 3,
                  fontSize: 12, color: ev.scheduled_date ? 'var(--text)' : 'var(--text3)',
                }}>
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none"
                    stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <rect x="3" y="5" width="18" height="16" rx="2" />
                    <path d="M3 10h18M8 3v4M16 3v4" />
                  </svg>
                  <span>{ev.scheduled_date ? format(new Date(ev.scheduled_date + 'T00:00:00'), 'M/d') : '—'}</span>
                  <input type="date"
                    value={ev.scheduled_date || ''}
                    onChange={e => moveItem(ev.id, e.target.value)}
                    title="Scheduled date — tap to change"
                    style={{
                      position: 'absolute', inset: 0, width: '100%', height: '100%',
                      opacity: 0, border: 'none', padding: 0, margin: 0, cursor: 'pointer',
                    }} />
                </div>
                {eventCard(ev, false, sortBy === 'priority' ? displayRows : null, true)}
              </div>
            ))}
          </div>
        )}

        {view === 'list' && (
          <div className="card cal-list-table" style={{ overflow: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
              <thead>
                <tr style={{ background: 'var(--bg3)' }}>
                  <th style={{ width: 28, padding: '10px 0 10px 14px' }}></th>
                  <th style={{ width: 24, padding: '10px 0', textAlign: 'center' }}>
                    <button
                      onClick={toggleSelectAll}
                      title="Select / clear all rows shown"
                      style={{
                        width: 15, height: 15, borderRadius: '50%', padding: 0, cursor: 'pointer', verticalAlign: 'middle',
                        border: (displayRows.length > 0 && displayRows.every(r => selectedIds.has(r.id))) ? 'none' : '1.5px solid var(--text3)',
                        background: (displayRows.length > 0 && displayRows.every(r => selectedIds.has(r.id))) ? 'var(--accent)' : 'transparent',
                      }} />
                  </th>
                  {['Date','Client','No','Project','Item','Chk','Note','Hot','Type','Tags','','Status'].map(h => {
                    const isClientSort = h === 'Client'
                    const clientActive = isClientSort && sortBy === 'clientNo'
                    return (
                      <th key={h}
                        onClick={isClientSort ? () => setSortBy('clientNo') : undefined}
                        title={isClientSort ? 'Sort by client, then job number' : undefined}
                        style={{ padding: '10px 14px', textAlign: 'left', fontSize: 11, fontWeight: 600, letterSpacing: '0.04em', textTransform: 'uppercase', color: clientActive ? 'var(--text)' : 'var(--text3)', cursor: isClientSort ? 'pointer' : undefined, userSelect: isClientSort ? 'none' : undefined, whiteSpace: 'nowrap' }}>
                        {h}{clientActive ? ' ▲' : ''}
                      </th>
                    )
                  })}
                  <th style={{ width: 44 }}></th>
                </tr>
              </thead>
              <tbody>
                {displayRows.length === 0 ? (
                  <tr><td colSpan={15} style={{ padding: 24, textAlign: 'center', color: 'var(--text3)', fontSize: 13 }}>
                    {scope === 'all' ? 'No items match these filters.' : 'No items in this range.'}
                  </td></tr>
                ) : displayRows.map((ev, idx) => {
                  const cat     = ev.project?.category
                  const done    = ev.status === 'Complete'
                  const company  = ev.project?.client?.company || ''
                  const alias    = ev.project?.client?.alias || company
                  const projName = ev.project?.name || ''
                  const projNum  = ev.project?.project_number || ''
                  const projActive = projName && filterProject === projName && filterClient === company
                  const canDrag = sortBy === 'priority'
                  const compFmt  = ev.completed_date ? format(new Date(ev.completed_date + 'T00:00:00'), 'M/d/yy') : ''
                  return (
                    <tr key={ev.id}
                      onDragOver={canDrag ? (e => overListRow(e, idx)) : undefined}
                      onDrop={canDrag ? (() => dropListRow(idx)) : undefined}
                      onDragEnd={canDrag ? endListDrag : undefined}
                      style={{
                        borderTop: listOverIdx === idx && listDragIdx !== idx
                          ? '2px solid var(--accent)' : '1px solid var(--border)',
                        opacity: listDragIdx === idx ? 0.4 : 1,
                        background: done ? catColor(cat) : 'transparent',
                      }}>
                      {/* height:1px on the td + height:100% on the child is the standard
                          trick to make a div fill a table row's actual height. */}
                      <td style={{ width: 26, height: 1, padding: '4px 0 4px 12px' }}>
                        <div
                          draggable={canDrag}
                          onDragStart={canDrag ? (e => startListDrag(e, idx)) : undefined}
                          title={canDrag ? 'Drag to reorder priority' : 'Switch sort to Priority to reorder'}
                          style={{
                            width: 18, height: '100%', minHeight: 30,
                            borderRadius: 4,
                            background: catColor(cat),
                            display: 'flex', alignItems: 'center', justifyContent: 'center',
                            fontSize: 11, userSelect: 'none',
                            cursor: canDrag ? 'grab' : 'default',
                            color: canDrag ? 'rgba(0,0,0,0.35)' : 'transparent',
                          }}>
                          ⠿
                        </div>
                      </td>
                      <td style={{ width: 24, padding: '10px 0', textAlign: 'center' }}>
                        <button
                          onClick={() => toggleSelect(ev.id)}
                          title={selectedIds.has(ev.id) ? 'Selected — click to deselect' : 'Select for batch date change'}
                          style={{
                            width: 16, height: 16, borderRadius: '50%', padding: 0, cursor: 'pointer', verticalAlign: 'middle',
                            border: selectedIds.has(ev.id) ? 'none' : '1.5px solid var(--text3)',
                            background: selectedIds.has(ev.id) ? 'var(--accent)' : 'transparent',
                          }} />
                      </td>
                      <td style={{ padding: '10px 14px', whiteSpace: 'nowrap' }}>
                        <input type="date"
                          value={ev.scheduled_date || ''}
                          onChange={e => moveItem(ev.id, e.target.value)}
                          style={{
                            padding: '3px 6px', borderRadius: 6, fontSize: 13,
                            border: '1px solid var(--border)',
                            background: ev.scheduled_date ? 'var(--bg4)' : 'transparent',
                            color: ev.scheduled_date ? 'var(--text)' : 'var(--text3)',
                            cursor: 'text',
                          }}
                          title="Scheduled date — clear it to send this item back to the unscheduled backlog" />
                        <select
                          value={ev.scheduled_hour ?? ''}
                          onChange={e => moveItem(ev.id, ev.scheduled_date, e.target.value === '' ? null : Number(e.target.value))}
                          disabled={!ev.scheduled_date}
                          style={{
                            marginLeft: 6, padding: '3px 6px', borderRadius: 6, fontSize: 13,
                            border: '1px solid var(--border)',
                            background: ev.scheduled_hour != null ? 'var(--bg4)' : 'transparent',
                            color: ev.scheduled_hour != null ? 'var(--text)' : 'var(--text3)',
                            cursor: ev.scheduled_date ? 'pointer' : 'not-allowed',
                          }}
                          title={ev.scheduled_date ? 'Scheduled time — top of the hour' : 'Set a date first'}>
                          <option value="">Any time</option>
                          {HOURS.map(h => <option key={h} value={h}>{fmtHour(h)}</option>)}
                        </select>
                      </td>
                      <td style={{ padding: '10px 14px', whiteSpace: 'nowrap' }}>
                        {company && (
                          <button
                            onClick={() => {
                              if (filterClient === company) {
                                const prev = clientScopeSnap.current
                                setFilterClient(prev ? prev.client : ''); setFilterProject(prev ? prev.project : '')
                                clientScopeSnap.current = null
                              } else {
                                if (!clientScopeSnap.current) clientScopeSnap.current = { client: filterClient, project: filterProject }
                                setFilterClient(company); setFilterProject('')
                              }
                            }}
                            title={filterClient === company ? 'Back to previous list' : `Isolate ${alias} — all items`}
                            style={{
                              width: 14, height: 14, borderRadius: '50%', marginRight: 8,
                              border: '1.5px solid var(--text3)', cursor: 'pointer', padding: 0,
                              background: filterClient === company ? 'var(--text3)' : 'transparent',
                              verticalAlign: 'middle',
                            }} />
                        )}
                        <span style={{
                          display: 'inline-block', width: 84, boxSizing: 'border-box',
                          padding: '3px 10px', borderRadius: 8, fontSize: 12,
                          background: done ? 'var(--bg3)' : catColor(cat), color: 'var(--text)', verticalAlign: 'middle',
                          whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
                        }}>{alias || catLabel(cat)}</span>
                      </td>
                      <td style={{ padding: '10px 14px', color: 'var(--text3)', whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>
                        {projNum || '—'}
                      </td>
                      <td style={{ padding: '10px 14px', color: 'var(--text2)', whiteSpace: 'nowrap' }}>
                        {projName && (
                          <button
                            onClick={() => {
                              if (projActive) { setFilterProject('') }
                              else { setFilterClient(company); setFilterProject(projName) }
                            }}
                            title={projActive ? 'Back to client list' : `Show only ${projName}`}
                            style={{
                              width: 14, height: 14, borderRadius: '50%', marginRight: 8,
                              border: '1.5px solid var(--text3)', cursor: 'pointer', padding: 0,
                              background: projActive ? 'var(--text3)' : 'transparent',
                              verticalAlign: 'middle',
                            }} />
                        )}
                        <span style={{ verticalAlign: 'middle', display: 'inline-block', minWidth: 120 }}>
                          <EditableCell value={projName} onSave={text => updateProjectName(ev.project_id, text)} />
                        </span>
                      </td>
                      <td style={{ padding: '10px 14px', color: 'var(--text)', fontWeight: 500 }}>
                        <EditableCell value={ev.name} onSave={text => updateItemName(ev.id, text)} />
                      </td>
                      <td
                        style={{ padding: '10px 14px', width: 60, textAlign: 'center', cursor: 'pointer', whiteSpace: 'nowrap' }}
                        onClick={(e) => updateChecked(ev.id, e.shiftKey ? null : new Date().toISOString())}
                        title="Click to check · Shift-click to clear"
                      >
                        {(() => {
                          if (!ev.checked_at) return <span style={{ color: 'var(--text3)' }}>—</span>
                          const d = new Date(ev.checked_at)
                          const label = `${String(d.getMonth()+1).padStart(2,'0')}/${String(d.getDate()).padStart(2,'0')}`
                          const startOfDay = (x) => { const t = new Date(x); t.setHours(0, 0, 0, 0); return t.getTime() }
                          const ageDays = Math.floor((startOfDay(new Date()) - startOfDay(d)) / 86400000)
                          const bg = ageDays <= 0 ? '#22c55e' : ageDays < 30 ? '#3b82f6' : '#ef4444'
                          return (
                            <span style={{
                              background: bg,
                              color: '#fff', borderRadius: 4,
                              padding: '1px 5px', fontSize: 11, display: 'inline-block',
                            }}>{label}</span>
                          )
                        })()}
                      </td>
                      <td style={{ padding: '10px 14px', minWidth: 180, verticalAlign: 'top' }}>
                        <NoteCell value={ev.note} onSave={text => updateNote(ev.id, text)} textColor="var(--text)" />
                      </td>
                      <td style={{ padding: '10px 14px', textAlign: 'center', whiteSpace: 'nowrap' }}>
                        <button
                          onClick={() => updateItemHot(ev.id, !ev.is_hot)}
                          title={ev.is_hot ? 'Hot — click for Normal' : 'Normal — click for Hot'}
                          style={{
                            width: 13, height: 13, borderRadius: '50%', padding: 0,
                            border: 'none', cursor: 'pointer', verticalAlign: 'middle',
                            background: ev.is_hot ? '#e05252' : '#6ab04c',
                          }} />
                      </td>
                      <td style={{ padding: '10px 14px', whiteSpace: 'nowrap' }}>
                        <select value={ev.item_type || 'Task'} onChange={e => updateItemType(ev.id, e.target.value)}
                          title="Item type"
                          style={{
                            padding: '3px 8px', borderRadius: 6, fontSize: 13, cursor: 'pointer',
                            border: '1px solid transparent', background: 'transparent',
                            color: 'var(--text2)',
                          }}
                          onFocus={e => { e.target.style.border = '1px solid var(--accent)'; e.target.style.background = 'var(--bg2)' }}
                          onBlur={e => { e.target.style.border = '1px solid transparent'; e.target.style.background = 'transparent' }}>
                          {ITEM_TYPES.map(t => <option key={t} value={t}>{t}</option>)}
                        </select>
                      </td>
                      <td style={{ padding: '10px 14px', minWidth: 120 }}>
                        <TagCell tags={ev.tags || []} suggestions={tagOptions} onSave={tags => updateItemTags(ev.id, tags)} />
                      </td>
                      <td style={{ padding: '10px 6px', whiteSpace: 'nowrap', position: 'relative' }}
                        ref={urlEditId === ev.id ? urlPopoverRef : undefined}>
                        <div style={{ display: 'inline-flex', gap: 4, verticalAlign: 'middle' }}>
                          <button style={ICON_BTN}
                            onClick={() => setUrlEditId(v => v === ev.id ? null : ev.id)}
                            title="Edit URL">
                            <EditLinkIcon />
                          </button>
                          <a
                            href={ev.url || undefined}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={e => { if (!ev.url) e.preventDefault() }}
                            title={ev.url || 'No URL set'}
                            style={{
                              ...ICON_BTN, textDecoration: 'none', padding: '3px 6px',
                              opacity: ev.url ? 1 : 0.35,
                              pointerEvents: ev.url ? 'auto' : 'none',
                              background: ev.url ? '#22c55e' : undefined,
                              color: ev.url ? '#fff' : undefined,
                              borderColor: ev.url ? '#22c55e' : undefined,
                            }}>
                            <ExternalLinkIcon />
                          </a>
                        </div>
                        {urlEditId === ev.id && (
                          <div style={{
                            position: 'absolute', right: 0, top: 'calc(100% + 4px)', zIndex: 300,
                            background: 'var(--bg2)', border: '1px solid var(--border)',
                            borderRadius: 8, boxShadow: '0 4px 18px rgba(0,0,0,0.18)',
                            padding: 8, minWidth: 280, display: 'flex', gap: 6, alignItems: 'center',
                          }}>
                            <input
                              ref={urlInputRef}
                              value={urlDraft}
                              onChange={e => setUrlDraft(e.target.value)}
                              onKeyDown={e => { if (e.key === 'Enter') commitUrl(); if (e.key === 'Escape') setUrlEditId(null) }}
                              placeholder="https://…"
                              style={{ flex: 1, fontSize: 12, padding: '3px 7px', border: '1px solid var(--border)', borderRadius: 4, background: 'var(--bg)', color: 'var(--text)', outline: 'none' }}
                            />
                            <button className="btn btn-primary btn-sm" onClick={commitUrl}>Save</button>
                          </div>
                        )}
                      </td>
                      <td style={{ padding: '10px 14px', whiteSpace: 'nowrap' }}>
                        <button
                          onClick={() => updateItemStatus(ev.id, done ? 'Open' : 'Complete')}
                          title={done ? 'Mark open' : 'Mark complete'}
                          style={{
                            width: 16, height: 16, borderRadius: '50%', padding: 0,
                            cursor: 'pointer', verticalAlign: 'middle', marginRight: 8,
                            border: done ? 'none' : '1.5px solid rgba(0,0,0,0.22)',
                            background: done ? catColorDark(cat) : 'transparent',
                          }} />
                        <span style={{
                          fontSize: 13, verticalAlign: 'middle',
                          color: done ? 'var(--text)' : 'var(--text2)',
                          fontWeight: done ? 600 : 400,
                        }}>{done ? 'Complete' : (
                          <select value={ev.work_status || ''}
                            onChange={e => e.target.value === '__complete__' ? updateItemStatus(ev.id, 'Complete') : updateWorkStatus(ev.id, e.target.value)}
                            title="Work status"
                            style={{
                              padding: '2px 6px', borderRadius: 6, fontSize: 12,
                              border: '1px solid var(--border)', background: 'var(--bg2)',
                              color: ev.work_status ? 'var(--text)' : 'var(--text3)', cursor: 'pointer', outline: 'none',
                            }}>
                            <option value="">Open</option>
                            {WORK_STATUSES.map(s => <option key={s} value={s}>{s}</option>)}
                            <option value="__complete__">Complete</option>
                          </select>
                        )}</span>
                        {ev.status === 'Complete' && (
                          <input type="date"
                            value={ev.completed_date || ''}
                            onChange={e => updateCompletedDate(ev.id, e.target.value)}
                            style={{
                              marginLeft: 8, padding: '2px 6px', borderRadius: 6, fontSize: 12,
                              border: '1px solid var(--border)', background: 'var(--bg2)', color: 'var(--text2)',
                              cursor: 'text',
                            }} title="Completion date — edit if you finished on a different day" />
                        )}
                      </td>
                      <td style={{ width: 44, padding: '10px 14px 10px 0', textAlign: 'center' }}>
                        <button
                          onClick={() => deleteItem(ev)}
                          title="Delete item"
                          style={{
                            background: 'none', border: 'none', cursor: 'pointer',
                            padding: 4, lineHeight: 0, color: 'var(--text3)',
                          }}
                          onMouseEnter={e => { e.currentTarget.style.color = 'var(--red)' }}
                          onMouseLeave={e => { e.currentTarget.style.color = 'var(--text3)' }}>
                          <svg width="15" height="15" viewBox="0 0 24 24" fill="none"
                            stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M3 6h18M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2m3 0v14a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V6" />
                            <path d="M10 11v6M14 11v6" />
                          </svg>
                        </button>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}

        {/* Day detail panel */}
        {view === 'month' && selectedDay && (
          <div className="card" style={{ marginTop: 16 }}>
            <div className="card-header">
              <span className="card-title">{format(selectedDay, 'EEEE, MMMM d')}</span>
              <span style={{ fontSize: 12, color: 'var(--text3)' }}>
                {selectedEvents.length} event{selectedEvents.length !== 1 ? 's' : ''}
              </span>
              <button
                className="btn btn-ghost btn-sm"
                onClick={() => setSelectedDay(null)}
                style={{ marginLeft: 'auto' }}
              >
                ✕
              </button>
            </div>

            {loading ? (
              <div style={{ padding: '20px', color: 'var(--text3)', fontSize: 13, textAlign: 'center' }}>Loading…</div>
            ) : selectedEvents.length === 0 ? (
              <div style={{ padding: '24px 20px', color: 'var(--text3)', fontSize: 13, textAlign: 'center' }}>
                No events scheduled for this day.
              </div>
            ) : selectedEvents.map((ev, i) => {
              const cat = ev.project?.category
              return (
                <div key={i} style={{
                  display: 'flex', alignItems: 'center', gap: 14,
                  padding: '12px 20px',
                  borderBottom: i < selectedEvents.length - 1 ? '1px solid var(--border)' : 'none',
                }}>
                  <div style={{
                    width: 10, height: 10, borderRadius: '50%',
                    background: catColor(cat), flexShrink: 0,
                  }} />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 13, fontWeight: 500, color: 'var(--text)', marginBottom: 2 }}>
                      {ev.name}
                    </div>
                    <div style={{ fontSize: 11, color: 'var(--text3)' }}>
                      {ev.project?.name}{ev.project?.client?.company ? ` · ${ev.project.client.company}` : ''}
                    </div>
                  </div>
                  <span style={{
                    fontSize: 11, fontWeight: 600,
                    padding: '2px 8px', borderRadius: 20,
                    background: catColor(cat), color: 'var(--text)', flexShrink: 0,
                  }}>
                    {catLabel(cat)}
                  </span>
                  <span style={{ fontSize: 11, color: 'var(--text3)', flexShrink: 0 }}>
                    {ev.status || 'Open'}
                  </span>
                </div>
              )
            })}
          </div>
        )}
      </div>

    </div>
  )
}
