import { useState, useEffect, useRef, useMemo, Fragment } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { CATEGORY_COLORS } from '../lib/categories'
import { deleteItemCascade, getItemProofCount } from '../lib/items'
import { useAuth } from '../lib/auth'
import { DEMO_PROJECTS, DEMO_CLIENTS, PRIORITIES, PROOF_STATUSES, INV_STATUSES, COLLECT_STATUSES } from '../lib/demo-data'
import { StatusBadge, Modal, EmptyState, PillNav, FormGroup, fmt$, initials, NoteCell } from '../components/ui'
import iconTodo      from '../assets/icon_todo.svg'
import iconTodoEmpty from '../assets/icon_todo_empty.svg'
import iconItem      from '../assets/icon_item.svg'
import iconItemEmpty from '../assets/icon_item_empty.svg'
import iconProofs from '../assets/icon_proofs.svg'

const isDemo = !import.meta.env.VITE_SUPABASE_URL
const PRODUCT_TYPES = ['ST', 'CO', 'DS', 'OH']

const CATEGORY_OPTIONS = [
  { value: 'primary',    label: 'Primary' },
  { value: 'secondary',  label: 'Secondary' },
  { value: 'accounting', label: 'Accounting' },
  { value: 'overhead',   label: 'Overhead' },
  { value: 'charity',    label: 'Charity' },
  { value: 'personal',   label: 'Personal' },
]

// Project-level statuses (projects.work_status / projects.financial_status, both nullable).
// List order is workflow order and drives the column sort.
// New projects start at Open (database default); a null is treated as Open everywhere.
const PROJECT_WORK_STATUSES      = ['Open', 'In Progress', 'On Hold', 'Follow Up', 'Complete']
const PROJECT_FINANCIAL_STATUSES = ['Open', 'Hourly', 'Estimate', 'Invoice', 'Collect', 'Complete']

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

// '' = all, else an exact status value
function matchesStatus(value, filter) {
  return !filter || (value || 'Open') === filter
}

// Complete only when Work and Financial are both Complete, so anything not closed out stays visible.
function isProjectComplete(p) {
  return p.work_status === 'Complete' && p.financial_status === 'Complete'
}

// ── SHARED HELPERS ───────────────────────────────────────────────────────
function Avatar({ name, size = 26, bg }) {
  return (
    <div style={{
      width: size, height: size, borderRadius: '50%',
      background: bg || 'var(--accent)',
      display: 'flex', alignItems: 'center', justifyContent: 'center',
      fontSize: size * 0.42, fontWeight: 600, color: '#fff',
      flexShrink: 0, userSelect: 'none',
    }}>
      {initials(name)}
    </div>
  )
}

function DragDots() {
  return (
    <svg width="12" height="12" viewBox="0 0 12 12" fill="currentColor" style={{ color: '#333', cursor: 'grab' }}>
      <circle cx="3.5" cy="2.5" r="1.1"/><circle cx="8.5" cy="2.5" r="1.1"/>
      <circle cx="3.5" cy="6"   r="1.1"/><circle cx="8.5" cy="6"   r="1.1"/>
      <circle cx="3.5" cy="9.5" r="1.1"/><circle cx="8.5" cy="9.5" r="1.1"/>
    </svg>
  )
}

function CheckIcon({ done }) {
  return done
    ? <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="M20 6L9 17l-5-5"/></svg>
    : <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="3" y="3" width="18" height="18" rx="2"/></svg>
}

function PlusIcon() {
  return <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
    <line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>
  </svg>
}

function ArchiveIcon() {
  return <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
    <polyline points="21 8 21 21 3 21 3 8"/>
    <rect x="1" y="3" width="22" height="5"/>
    <line x1="10" y1="12" x2="14" y2="12"/>
  </svg>
}

function RestoreIcon() {
  return <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
    <polyline points="1 4 1 10 7 10"/>
    <path d="M3.51 15a9 9 0 1 0 .49-3.3"/>
  </svg>
}

function TrashIcon() {
  return <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
    <polyline points="3 6 5 6 21 6"/>
    <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/>
    <path d="M10 11v6"/><path d="M14 11v6"/>
    <path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/>
  </svg>
}

function CommentIcon({ hasUrl }) {
  return (
    <svg width="25" height="25" viewBox="0 0 25 25" xmlns="http://www.w3.org/2000/svg"
      style={{ display: 'block', opacity: hasUrl ? 1 : 0.35 }}>
      <circle cx="12.5" cy="12.5" r="12.5"/>
      <g>
        <path fill="#fff" d="M12.5,5.08c-4.57,0-8.28,3.16-8.28,7.07,0,2.27,1.26,4.29,3.21,5.59v3.57l2.67-2.4c.76.2,1.56.3,2.4.3,4.57,0,8.28-3.16,8.28-7.07s-3.71-7.07-8.28-7.07Z"/>
        <path d="M16.74,10.99h-8.48c-.28,0-.5-.22-.5-.5s.22-.5.5-.5h8.48c.28,0,.5.22.5.5s-.22.5-.5.5Z"/>
        <path d="M16.74,14.31h-8.48c-.28,0-.5-.22-.5-.5s.22-.5.5-.5h8.48c.28,0,.5.22.5.5s-.22.5-.5.5Z"/>
      </g>
    </svg>
  )
}

function fmtCommentDate(ts) {
  if (!ts) return ''
  const d = new Date(ts)
  return `${d.getMonth() + 1}/${d.getDate()}/${String(d.getFullYear()).slice(2)}`
}

function ViewOpenIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 25 25" fill="currentColor">
      <path d="M18.22,11.18c-.28,0-.5.22-.5.5v5.49c0,.89-.72,1.62-1.62,1.62H7.93c-.89,0-1.62-.72-1.62-1.62v-8.17c0-.89.73-1.62,1.62-1.62h5.32c.28,0,.5-.22.5-.5s-.22-.5-.5-.5h-5.32c-1.44,0-2.62,1.17-2.62,2.62v8.17c0,1.44,1.17,2.62,2.62,2.62h8.17c1.44,0,2.62-1.17,2.62-2.62v-5.49c0-.28-.22-.5-.5-.5Z"/>
      <path d="M14.8,5.22c-.28,0-.5.22-.5.5s.22.5.5.5h3.18l-8.69,8.69c-.2.2-.2.51,0,.71.1.1.23.15.35.15s.26-.05.35-.15l8.69-8.69v3.18c0,.28.22.5.5.5s.5-.22.5-.5v-4.89h-4.89Z"/>
    </svg>
  )
}

function fmtUpdated(updatedAt, updaterName) {
  if (!updatedAt) return ''
  const d  = new Date(updatedAt)
  const mo = d.getMonth() + 1
  const dy = d.getDate()
  const yr = String(d.getFullYear()).slice(2)
  const by = updaterName ? ` by ${initials(updaterName)}` : ''
  return `${mo}/${dy}/${yr}${by}`
}

// ── DRAWER TASK ROW ──────────────────────────────────────────────────────
function DrawerTaskRow({ task, profiles, onSave, onAdd, onDelete, onDragStart, onDragOver, onDrop, isDragging, isDragTarget, currentCycle, projectCycleTag, onStamp }) {
  const [editField, setEditField] = useState(null)
  const [noteVal,   setNoteVal]   = useState(task.note || '')
  const [snoteVal,  setSnoteVal]  = useState(task.status_note || '')
  const [assignOpen, setAssignOpen] = useState(false)
  const assignRef    = useRef(null)
  const noteValRef   = useRef(task.note || '')
  const snoteValRef  = useRef(task.status_note || '')

  useEffect(() => {
    if (!assignOpen) return
    function handleClick(e) {
      if (assignRef.current && !assignRef.current.contains(e.target)) setAssignOpen(false)
    }
    document.addEventListener('mousedown', handleClick)
    return () => document.removeEventListener('mousedown', handleClick)
  }, [assignOpen])

  function commitNote() {
    setEditField(null)
    if (noteValRef.current.trim() !== (task.note || '').trim()) onSave(task.id, { note: noteValRef.current.trim() })
  }

  function commitStatusNote() {
    setEditField(null)
    if (snoteValRef.current.trim() !== (task.status_note || '').trim()) onSave(task.id, { status_note: snoteValRef.current.trim() })
  }

  const assignee = profiles.find(p => p.id === task.assigned_to)

  return (
    <tr
      className="task-row"
      draggable
      onDragStart={onDragStart}
      onDragOver={onDragOver}
      onDrop={onDrop}
      style={{
        opacity: isDragging ? 0.4 : 1,
        background: isDragTarget ? 'var(--accent-glow)' : '#f7fff5',
        transition: 'background 0.1s',
      }}
    >
      {/* drag handle */}
      <td style={{ padding: '7px 4px 7px 12px', width: 25, cursor: 'grab', borderBottom: '1px solid #9dc691', borderRight: '1px solid #9dc691' }}>
        <DragDots />
      </td>

      <td style={{ width: 65, borderBottom: '1px solid #9dc691', borderRight: '1px solid #9dc691' }} />

      {/* cycle stamp */}
      <td style={{ width: 36, textAlign: 'center', borderBottom: '1px solid #9dc691', borderRight: '1px solid #9dc691' }}>
        <button
          onClick={() => onStamp()}
          title={projectCycleTag === currentCycle ? `Stamped ${currentCycle}` : `Stamp cycle ${currentCycle}`}
          style={{
            width: 26, height: 26, borderRadius: '50%', border: projectCycleTag === currentCycle ? 'none' : '1.5px solid var(--border2)',
            background: projectCycleTag === currentCycle ? 'var(--green)' : 'transparent',
            color: projectCycleTag === currentCycle ? '#fff' : 'var(--text3)',
            cursor: 'pointer', padding: 0, margin: '0 auto', display: 'flex', alignItems: 'center', justifyContent: 'center',
            fontFamily: 'DM Mono, monospace', fontSize: 11, fontWeight: 700,
          }}
        >
          {projectCycleTag || '·'}
        </button>
      </td>

      {/* task text */}
      <td className="td-main" style={{ borderBottom: '1px solid #9dc691', borderRight: '1px solid #9dc691' }}>
        {editField === 'note' ? (
          <textarea
            autoFocus
            ref={el => { if (el) { el.style.height = 'auto'; el.style.height = el.scrollHeight + 'px' } }}
            value={noteVal}
            onChange={e => {
              setNoteVal(e.target.value)
              noteValRef.current = e.target.value
              e.target.style.height = 'auto'
              e.target.style.height = e.target.scrollHeight + 'px'
            }}
            onBlur={commitNote}
            onKeyDown={e => { if (e.key === 'Escape') { setNoteVal(task.note || ''); setEditField(null) } }}
            style={{ width: '100%', background: 'var(--bg3)', border: '1px solid var(--accent)', borderRadius: 6, padding: '3px 7px', color: 'var(--text)', fontSize: 13, resize: 'none', lineHeight: '1.4', boxSizing: 'border-box', overflow: 'hidden', minHeight: '28px' }}
          />
        ) : (
          <span
            onClick={() => { setNoteVal(task.note || ''); setEditField('note') }}
            style={{ cursor: 'text', display: 'block', minHeight: 20, whiteSpace: 'pre-wrap' }}
          >
            {task.note || <span style={{ color: 'var(--text3)' }}>Click to add…</span>}
          </span>
        )}
      </td>

      {/* status note */}
      <td style={{ padding: '7px 12px', fontSize: 13, color: 'var(--text3)', borderBottom: '1px solid #9dc691', borderRight: '1px solid #9dc691' }}>
        {editField === 'status_note' ? (
          <textarea
            autoFocus
            ref={el => { if (el) { el.style.height = 'auto'; el.style.height = el.scrollHeight + 'px' } }}
            value={snoteVal}
            onChange={e => { setSnoteVal(e.target.value); snoteValRef.current = e.target.value; e.target.style.height = 'auto'; e.target.style.height = e.target.scrollHeight + 'px' }}
            onBlur={commitStatusNote}
            onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); commitStatusNote() } if (e.key === 'Escape') { setSnoteVal(task.status_note || ''); setEditField(null) } }}
            style={{ width: '100%', background: 'var(--bg3)', border: '1px solid var(--accent)', borderRadius: 6, padding: '3px 7px', color: 'var(--text)', fontSize: 13, resize: 'none', lineHeight: '1.4', boxSizing: 'border-box', overflow: 'hidden', minHeight: '28px' }}
          />
        ) : (
          <span
            onClick={() => { setSnoteVal(task.status_note || ''); setEditField('status_note') }}
            style={{ cursor: 'text', display: 'block', minHeight: 20, color: task.status_note ? 'var(--text2)' : 'var(--text3)', fontSize: 13, whiteSpace: 'pre-wrap' }}
          >
            {task.status_note || 'Add note…'}
          </span>
        )}
      </td>

      {/* status dot — click to toggle Normal ↔ Hot */}
      <td style={{ width: 52, textAlign: 'center', borderBottom: '1px solid #9dc691', borderRight: '1px solid #9dc691' }}>
        <button
          onClick={() => onSave(task.id, { status: task.status === 'Hot' ? 'Normal' : 'Hot' })}
          title={task.status === 'Hot' ? 'Hot — click for Normal' : 'Normal — click for Hot'}
          style={{
            width: 32, height: 32, border: 'none', background: 'none',
            cursor: 'pointer', padding: 0, margin: '0 auto',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
          }}
          onMouseEnter={e => e.currentTarget.firstChild.style.opacity = '0.8'}
          onMouseLeave={e => e.currentTarget.firstChild.style.opacity = '1'}
        >
          <div style={{
            width: 12, height: 12, borderRadius: '50%', flexShrink: 0,
            background: task.status === 'Hot' ? 'var(--red)' : 'var(--green)',
            transition: 'opacity 0.15s',
          }} />
        </button>
      </td>

      {/* assigned */}
      <td style={{ position: 'relative', padding: '7px 12px', fontSize: 12, color: 'var(--text3)', borderBottom: '1px solid #9dc691', borderRight: '1px solid #9dc691' }} ref={assignRef}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
          {assignee
            ? <Avatar name={assignee.name} size={24} />
            : <div style={{ width: 24, height: 24, borderRadius: '50%', border: '1.5px dashed var(--border2)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text3)', fontSize: 13 }}>?</div>
          }
          <button
            className="btn btn-ghost btn-icon btn-sm"
            onClick={e => { e.stopPropagation(); setAssignOpen(v => !v) }}
            style={{ padding: '1px 3px', fontSize: 13, lineHeight: 1, color: 'var(--text3)' }}
          >+</button>
        </div>
        {assignOpen && (
          <div style={{
            position: 'absolute', top: '100%', left: 0, zIndex: 200,
            background: 'var(--bg2)', border: '1px solid var(--border)',
            borderRadius: 8, boxShadow: 'var(--shadow-lg)',
            minWidth: 150, padding: '4px 0',
          }}>
            <div
              onClick={() => { onSave(task.id, { assigned_to: null }); setAssignOpen(false) }}
              style={{ padding: '7px 12px', cursor: 'pointer', fontSize: 13, color: 'var(--text3)' }}
            >— Unassigned</div>
            {profiles.map(p => (
              <div
                key={p.id}
                onClick={() => { onSave(task.id, { assigned_to: p.id }); setAssignOpen(false) }}
                style={{
                  display: 'flex', alignItems: 'center', gap: 8,
                  padding: '6px 12px', cursor: 'pointer', fontSize: 13,
                  background: p.id === task.assigned_to ? 'var(--accent-glow)' : undefined,
                  color: p.id === task.assigned_to ? 'var(--accent2)' : 'var(--text2)',
                }}
              >
                <Avatar name={p.name} size={20} />
                {p.name}
              </div>
            ))}
          </div>
        )}
      </td>

      {/* updated */}
      <td style={{ padding: '7px 12px', fontFamily: 'DM Mono, monospace', fontSize: 11, color: 'var(--text3)', whiteSpace: 'nowrap', borderBottom: '1px solid #9dc691', borderRight: '1px solid #9dc691' }}>
        {fmtUpdated(task.updated_at, task.updater?.name)}
      </td>

      {/* actions: add / done / delete */}
      <td style={{ padding: '7px 10px 7px 4px', whiteSpace: 'nowrap', borderBottom: '1px solid #9dc691' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 6 }}>
          <button
            className="btn btn-ghost btn-icon btn-sm"
            title="Add task below"
            onClick={e => { e.stopPropagation(); onAdd() }}
            style={{ color: 'var(--text3)', border: '1px solid #333' }}
          ><PlusIcon /></button>
          <button
            className="btn btn-ghost btn-icon btn-sm"
            onClick={e => { e.stopPropagation(); onSave(task.id, { status: task.status === 'Done' ? 'Open' : 'Done' }) }}
            title={task.status === 'Done' ? 'Mark Open' : 'Mark Done'}
            style={{ color: task.status === 'Done' ? 'var(--green)' : 'var(--text3)', border: '1px solid #333' }}
          >
            <CheckIcon done={task.status === 'Done'} />
          </button>
          <button
            className="btn btn-ghost btn-icon btn-sm"
            onClick={e => { e.stopPropagation(); onDelete(task.id) }}
            title="Delete task"
            style={{ color: 'var(--text3)', border: '1px solid #333' }}
          >
            <TrashIcon />
          </button>
        </div>
      </td>
    </tr>
  )
}

// ── TASK DRAWER ──────────────────────────────────────────────────────────
// ── ITEM DRAWER ──────────────────────────────────────────────────────────────
function ItemDrawer({ projectId, items, onAddItem, onUpdateItem, onDeleteItem, onReorder, expandedProofRows, itemProofs, onToggleProofExpand, onAddProof, onDeleteProof, onUpdateProof }) {
  const { profile } = useAuth()
  const [addingRow,   setAddingRow]   = useState(null) // null | { name, scheduled_date }
  const [dragIdx,     setDragIdx]     = useState(null)
  const [dragOverIdx, setDragOverIdx] = useState(null)
  const [editField,   setEditField]   = useState(null) // null | { itemId, field }
  const [editVal,     setEditVal]     = useState('')
  const [proofEditField,    setProofEditField]    = useState(null) // { proofId, itemId, field }
  const [proofEditVal,      setProofEditVal]      = useState('')
  const [openCommentDrawer, setOpenCommentDrawer] = useState(null) // proofId | null
  const [commentVal,        setCommentVal]        = useState('')
  const [drawerStatus,      setDrawerStatus]      = useState('')
  const [submitLabel,       setSubmitLabel]       = useState('Submit')
  const [proofComments,     setProofComments]     = useState({}) // { [proofId]: Comment[] }
  const [editingCommentId,  setEditingCommentId]  = useState(null)
  const [editingCommentVal, setEditingCommentVal] = useState('')
  const addInputRef     = useRef(null)
  const editValRef      = useRef('')
  const proofEditValRef = useRef('')

  async function deleteComment(proofId, commentId) {
    const { error } = await supabase.from('proof_comments').delete().eq('id', commentId)
    if (error) { console.error('deleteComment failed:', error.message); return }
    setProofComments(prev => ({
      ...prev,
      [proofId]: (prev[proofId] || []).filter(c => c.id !== commentId),
    }))
  }

  async function saveComment(proofId, commentId, newBody) {
    const trimmed = newBody.trim()
    if (!trimmed) return
    const { error } = await supabase.from('proof_comments').update({ body: trimmed }).eq('id', commentId)
    if (error) { console.error('saveComment failed:', error.message); return }
    setProofComments(prev => ({
      ...prev,
      [proofId]: (prev[proofId] || []).map(c => c.id === commentId ? { ...c, body: trimmed } : c),
    }))
    setEditingCommentId(null)
  }

  async function loadProofComments(proofId) {
    const { data } = await supabase
      .from('proof_comments')
      .select('id, body, created_at, profile_id, is_internal, profile:profiles(name)')
      .eq('proof_id', proofId)
      .order('created_at', { ascending: true })
    setProofComments(prev => ({ ...prev, [proofId]: data || [] }))
  }

  function toggleCommentDrawer(proofId, currentStatus) {
    if (openCommentDrawer === proofId) {
      setOpenCommentDrawer(null)
      setCommentVal('')
      setDrawerStatus('')
      setSubmitLabel('Submit')
    } else {
      setOpenCommentDrawer(proofId)
      setCommentVal('')
      setDrawerStatus(currentStatus || 'Review')
      setSubmitLabel('Submit')
      loadProofComments(proofId)
    }
  }

  async function handleCommentSubmit(proofId) {
    if (!commentVal.trim()) return
    const { data, error } = await supabase
      .from('proof_comments')
      .insert({
        proof_id:    proofId,
        profile_id:  profile?.id,
        body:        commentVal.trim(),
        is_internal: false,
      })
      .select('id, body, created_at, profile_id, is_internal, profile:profiles(name)')
      .single()
    if (error) { console.error('proof_comments insert failed:', error.message); return }
    setCommentVal('')
    setSubmitLabel('Saved!')
    setTimeout(() => setSubmitLabel('Submit'), 1500)
    setProofComments(prev => ({
      ...prev,
      [proofId]: [...(prev[proofId] || []), data],
    }))
  }

  function startProofEdit(proofId, itemId, field, val) {
    setProofEditField({ proofId, itemId, field })
    setProofEditVal(val || '')
    proofEditValRef.current = val || ''
  }

  function commitProofEdit() {
    if (!proofEditField) return
    const { proofId, itemId, field } = proofEditField
    setProofEditField(null)
    onUpdateProof(itemId, proofId, { [field]: proofEditValRef.current.trim() || null })
  }

  function startEdit(item, field) {
    const val = field === 'scheduled_date' ? (item.scheduled_date || '') : item.name
    setEditField({ itemId: item.id, field })
    setEditVal(val)
    editValRef.current = val
  }

  async function commitEdit(item) {
    if (!editField) return
    const { field } = editField
    const original = field === 'scheduled_date' ? (item.scheduled_date || '') : item.name
    setEditField(null)
    const val = editValRef.current
    if (val === original) return
    const updates = { [field]: field === 'scheduled_date' ? (val || null) : val }
    await onUpdateItem(projectId, item.id, updates)
  }

  useEffect(() => {
    if (addingRow !== null) addInputRef.current?.focus()
  }, [addingRow])

  function handleDragStart(e, idx) {
    e.dataTransfer.effectAllowed = 'move'
    setDragIdx(idx)
  }

  function handleDragOver(e, idx) {
    e.preventDefault()
    setDragOverIdx(idx)
  }

  function handleDrop(toIdx) {
    if (dragIdx === null || dragIdx === toIdx) { setDragIdx(null); setDragOverIdx(null); return }
    const reordered = [...items]
    const [moved] = reordered.splice(dragIdx, 1)
    reordered.splice(toIdx, 0, moved)
    onReorder(projectId, reordered)
    setDragIdx(null)
    setDragOverIdx(null)
  }

  function startAdd() {
    setAddingRow({ name: '', scheduled_date: '' })
  }

  async function commitAdd() {
    const name = addingRow?.name?.trim()
    if (!name) { setAddingRow(null); return }
    await onAddItem(projectId, {
      name,
      scheduled_date: addingRow.scheduled_date || null,
    })
    setAddingRow(null)
  }

  function handleKeyDown(e) {
    if (e.key === 'Enter')  commitAdd()
    if (e.key === 'Escape') setAddingRow(null)
  }

  const thStyle = { padding: '6px 12px', textAlign: 'left', fontSize: 11, fontWeight: 600, letterSpacing: '0.07em', textTransform: 'uppercase', color: 'var(--text3)' }
  const proofThStyle = { padding: '6px 12px', textAlign: 'left', fontSize: 11, fontWeight: 600, letterSpacing: '0.07em', textTransform: 'uppercase', color: '#fff', background: '#d5b6dd', borderTop: 'none', borderBottom: 'none' }

  return (
    <div style={{ background: 'var(--bg3)', borderTop: '2px solid var(--border2)' }}>
      <table style={{ width: '100%', borderCollapse: 'collapse' }}>
        <thead>
          <tr>
            <th style={{ width: 25, padding: '6px 4px 6px 12px', background: '#89bac9', borderTop: 'none', borderBottom: 'none' }} />
            <th style={{ width: 75, background: '#89bac9', borderTop: 'none', borderBottom: 'none' }} />
            <th style={{ ...thStyle, width: 200, background: '#89bac9', color: '#fff', borderTop: 'none', borderBottom: 'none' }}>Item</th>
            <th style={{ ...thStyle, width: 75, background: '#89bac9', color: '#fff', borderTop: 'none', borderBottom: 'none' }}>Order</th>
            <th style={{ ...thStyle, width: 110, background: '#89bac9', color: '#fff', borderTop: 'none', borderBottom: 'none' }}>Scheduled</th>
            <th style={{ ...thStyle, width: 60, textAlign: 'center', background: '#89bac9', color: '#fff', borderTop: 'none', borderBottom: 'none' }}>Hot</th>
            <th style={{ ...thStyle, background: '#89bac9', color: '#fff', borderTop: 'none', borderBottom: 'none' }}>Note</th>
            <th style={{ width: 225, background: '#89bac9', borderTop: 'none', borderBottom: 'none' }} />
          </tr>
        </thead>
        <tbody>
          {items.length === 0 && addingRow === null && (
            <tr>
              <td colSpan={8} style={{ padding: '12px 16px', color: 'var(--text3)', fontSize: 13 }}>
                No items yet.
              </td>
            </tr>
          )}
          {items.map((item, idx) => {
            const isOverdue = item.scheduled_date && item.scheduled_date < new Date().toISOString().slice(0, 10)
            const proofOpen = expandedProofRows?.[item.id]
            return (
              <Fragment key={item.id}>
                <tr
                  className="item-row"
                  onDragOver={e => handleDragOver(e, idx)}
                  onDrop={() => handleDrop(idx)}
                  onDragEnd={() => { setDragIdx(null); setDragOverIdx(null) }}
                  style={{
                    background: '#e6f8fc',
                    opacity: dragIdx === idx ? 0.4 : 1,
                    outline: dragOverIdx === idx && dragIdx !== idx ? '2px solid var(--accent)' : undefined,
                    cursor: 'default',
                  }}
                >
                  <td
                    draggable
                    onDragStart={e => handleDragStart(e, idx)}
                    style={{ padding: '7px 4px 7px 12px', width: 25, cursor: 'grab', color: 'var(--text3)', fontSize: 14, userSelect: 'none', borderBottom: '1px solid #89bac9', borderRight: '1px solid #89bac9' }}
                  >⠿</td>
                  <td style={{ padding: '4px 0', borderBottom: '1px solid #89bac9', borderRight: '1px solid #89bac9', textAlign: 'center' }}>
                    <button
                      className="btn btn-ghost btn-icon"
                      onClick={e => { e.stopPropagation(); onToggleProofExpand(item.id) }}
                      title="Toggle Proofs"
                      style={{ padding: 0, border: 'none', background: 'none', opacity: proofOpen ? 1 : 0.45, transition: 'opacity 0.15s' }}
                    >
                      <img src={iconProofs} width={25} height={25} alt="Proofs" style={{ display: 'block' }} />
                    </button>
                  </td>
                  <td style={{ padding: '4px 12px', fontSize: 13, fontWeight: 600, color: 'var(--text)', borderBottom: '1px solid #89bac9', borderRight: '1px solid #89bac9' }}>
                    {editField?.itemId === item.id && editField.field === 'name' ? (
                      <input
                        autoFocus
                        value={editVal}
                        onChange={e => { setEditVal(e.target.value); editValRef.current = e.target.value }}
                        onBlur={() => commitEdit(item)}
                        onKeyDown={e => { if (e.key === 'Enter') e.target.blur(); if (e.key === 'Escape') { setEditField(null) } }}
                        style={{ width: '100%', background: 'var(--bg3)', border: '1px solid var(--accent)', borderRadius: 6, padding: '3px 7px', color: 'var(--text)', fontSize: 13, fontWeight: 600 }}
                      />
                    ) : (
                      <span style={{ cursor: 'text', display: 'block' }} onClick={() => startEdit(item, 'name')}>{item.name}</span>
                    )}
                  </td>
                  <td style={{ padding: '7px 12px', fontSize: 12, color: 'var(--text3)', fontFamily: 'DM Mono, monospace', borderBottom: '1px solid #89bac9', borderRight: '1px solid #89bac9', textAlign: 'center' }}>{item.item_number || '—'}</td>
                  <td style={{ padding: '4px 12px', fontSize: 12, fontFamily: 'DM Mono, monospace', color: isOverdue ? 'var(--red)' : 'var(--text3)', fontWeight: isOverdue ? 600 : 400, borderBottom: '1px solid #89bac9', borderRight: '1px solid #89bac9' }}>
                    {editField?.itemId === item.id && editField.field === 'scheduled_date' ? (
                      <input
                        autoFocus
                        type="date"
                        value={editVal}
                        onChange={e => { setEditVal(e.target.value); editValRef.current = e.target.value }}
                        onBlur={() => commitEdit(item)}
                        onKeyDown={e => { if (e.key === 'Enter') e.target.blur(); if (e.key === 'Escape') { setEditField(null) } }}
                        style={{ background: 'var(--bg3)', border: '1px solid var(--accent)', borderRadius: 6, padding: '3px 7px', color: 'var(--text)', fontSize: 12 }}
                      />
                    ) : (
                      <span style={{ cursor: 'text', display: 'block' }} onClick={() => startEdit(item, 'scheduled_date')}>
                        {item.scheduled_date
                          ? (() => { const [y,m,d] = item.scheduled_date.split('-'); return `${m}/${d}/${y.slice(2)}` })()
                          : '—'}
                      </span>
                    )}
                  </td>
                  <td style={{ padding: '4px 12px', textAlign: 'center', verticalAlign: 'middle', borderBottom: '1px solid #89bac9', borderRight: '1px solid #89bac9' }}>
                    <button
                      onClick={e => { e.stopPropagation(); onUpdateItem(projectId, item.id, { is_hot: !item.is_hot }) }}
                      title={item.is_hot ? 'Hot — click for Normal' : 'Normal — click for Hot'}
                      style={{
                        width: 13, height: 13, borderRadius: '50%', padding: 0,
                        border: 'none', cursor: 'pointer', verticalAlign: 'middle',
                        background: item.is_hot ? '#e05252' : '#6ab04c',
                      }} />
                  </td>
                  <td style={{ padding: '4px 12px', verticalAlign: 'top', borderBottom: '1px solid #89bac9', borderRight: '1px solid #89bac9' }}>
                    <NoteCell
                      value={item.note}
                      onSave={v => onUpdateItem(projectId, item.id, { note: v && v.trim() ? v : null })}
                    />
                  </td>
                  <td style={{ borderBottom: '1px solid #89bac9', padding: '7px 10px 7px 4px', whiteSpace: 'nowrap' }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 4 }}>
                      <button
                        className="btn btn-ghost btn-icon btn-sm"
                        onClick={e => { e.stopPropagation(); onDeleteItem(projectId, item.id) }}
                        title="Delete item"
                        style={{ color: 'var(--text3)', border: '1px solid #333' }}
                      >
                        <TrashIcon />
                      </button>
                      <button
                        className="btn btn-ghost btn-icon btn-sm"
                        onClick={e => { e.stopPropagation(); startAdd() }}
                        title="Add item"
                        style={{ border: '1px solid #333' }}
                      >
                        <PlusIcon />
                      </button>
                    </div>
                  </td>
                </tr>

                {/* Proof drawer — inline below this item row */}
                {proofOpen && (
                  <tr>
                    <td colSpan={6} style={{ padding: 0 }}>
                      <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                        <thead>
                          <tr>
                            <th style={{ width: 25, background: '#d5b6dd', borderTop: 'none', borderBottom: 'none' }} />
                            <th style={{ width: 65, background: '#d5b6dd', borderTop: 'none', borderBottom: 'none' }} />
                            <th style={{ ...proofThStyle, width: 200 }}>Item</th>
                            <th style={{ ...proofThStyle, width: 75 }}>Proof</th>
                            <th style={{ ...proofThStyle }}>Status</th>
                            <th style={{ ...proofThStyle }}>URL</th>
                            <th style={{ width: 225, background: '#d5b6dd', borderTop: 'none', borderBottom: 'none' }} />
                          </tr>
                        </thead>
                        <tbody>
                          {(itemProofs?.[item.id] || []).map(proof => (
                            <Fragment key={proof.id}>
                              <tr className="proof-row" style={{ background: '#f2eaf4' }}>
                                <td style={{ width: 25, borderBottom: '1px solid #d5b6dd', borderRight: '1px solid #d5b6dd' }} />
                                <td style={{ padding: '5px 8px', borderBottom: '1px solid #d5b6dd', borderRight: '1px solid #d5b6dd' }}>
                                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                                    <button
                                      className="btn btn-ghost btn-icon"
                                      onClick={e => { e.stopPropagation(); toggleCommentDrawer(proof.id, proof.status) }}
                                      style={{ padding: 0, border: 'none', background: 'none' }}
                                    >
                                      <CommentIcon hasUrl={!!proof.url} />
                                    </button>
                                  </div>
                                </td>
                                <td style={{ padding: '5px 12px', fontSize: 13, borderBottom: '1px solid #d5b6dd', borderRight: '1px solid #d5b6dd' }}>{item.name}</td>
                                <td style={{ width: 75, padding: '5px 12px', fontFamily: 'DM Mono, monospace', fontSize: 12, borderBottom: '1px solid #d5b6dd', borderRight: '1px solid #d5b6dd', textAlign: 'center' }}>
                                  {proofEditField?.proofId === proof.id && proofEditField.field === 'proof_version' ? (
                                    <input
                                      autoFocus
                                      value={proofEditVal}
                                      onChange={e => { setProofEditVal(e.target.value); proofEditValRef.current = e.target.value }}
                                      onBlur={commitProofEdit}
                                      onKeyDown={e => { if (e.key === 'Enter') commitProofEdit(); if (e.key === 'Escape') setProofEditField(null) }}
                                      style={{ width: 44, background: 'var(--bg3)', border: '1px solid var(--accent)', borderRadius: 4, padding: '2px 4px', color: 'var(--text)', fontSize: 12, fontFamily: 'DM Mono, monospace', textAlign: 'center' }}
                                    />
                                  ) : (
                                    <span
                                      onClick={() => startProofEdit(proof.id, item.id, 'proof_version', proof.proof_version || String.fromCharCode(64 + proof.version))}
                                      style={{ cursor: 'text', display: 'block', minHeight: 20 }}
                                    >
                                      {proof.proof_version || String.fromCharCode(64 + proof.version)}
                                    </span>
                                  )}
                                </td>
                                <td style={{ padding: '3px 8px', fontSize: 13, borderBottom: '1px solid #d5b6dd', borderRight: '1px solid #d5b6dd' }}>
                                  {proofEditField?.proofId === proof.id && proofEditField.field === 'status' ? (
                                    <select
                                      autoFocus
                                      value={proofEditVal}
                                      onChange={e => { setProofEditVal(e.target.value); proofEditValRef.current = e.target.value }}
                                      onBlur={commitProofEdit}
                                      onKeyDown={e => { if (e.key === 'Escape') setProofEditField(null) }}
                                      style={{ width: '100%', background: 'var(--bg3)', border: '1px solid var(--accent)', borderRadius: 6, padding: '3px 6px', color: 'var(--text)', fontSize: 13 }}
                                    >
                                      {['Review', 'Revise', 'Approved'].map(s => <option key={s} value={s}>{s}</option>)}
                                    </select>
                                  ) : (
                                    <span
                                      onClick={() => startProofEdit(proof.id, item.id, 'status', proof.status)}
                                      style={{
                                        cursor: 'pointer', display: 'inline-block',
                                        padding: '2px 10px', borderRadius: 12, fontSize: 12, fontWeight: 600, color: '#fff',
                                        background: proof.status === 'Approved' ? '#22C55E'
                                          : proof.status === 'Revise'   ? '#EF4444'
                                          : proof.status === 'Review'   ? '#F59E0B'
                                          : '#9CA3AF',
                                      }}
                                    >{proof.status || 'Open'}</span>
                                  )}
                                </td>
                                <td style={{ padding: '3px 8px', fontSize: 12, fontFamily: 'DM Mono, monospace', borderBottom: '1px solid #d5b6dd', borderRight: '1px solid #d5b6dd' }}>
                                  {proofEditField?.proofId === proof.id && proofEditField.field === 'url' ? (
                                    <input
                                      autoFocus
                                      value={proofEditVal}
                                      onChange={e => { setProofEditVal(e.target.value); proofEditValRef.current = e.target.value }}
                                      onBlur={commitProofEdit}
                                      onKeyDown={e => { if (e.key === 'Enter') commitProofEdit(); if (e.key === 'Escape') setProofEditField(null) }}
                                      placeholder="https://…"
                                      style={{ width: '100%', background: 'var(--bg3)', border: '1px solid var(--accent)', borderRadius: 6, padding: '3px 7px', color: 'var(--text)', fontSize: 12, fontFamily: 'DM Mono, monospace' }}
                                    />
                                  ) : (
                                    <span
                                      onClick={() => startProofEdit(proof.id, item.id, 'url', proof.url)}
                                      title={proof.url || undefined}
                                      style={{ cursor: 'text', display: 'block', minHeight: 20, maxWidth: 180, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: proof.url ? 'var(--text)' : 'var(--text3)' }}
                                    >{proof.url || 'URL'}</span>
                                  )}
                                </td>
                                <td style={{ padding: '5px 8px', whiteSpace: 'nowrap', borderBottom: '1px solid #d5b6dd' }}>
                                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 4 }}>
                                    <button
                                      className="btn btn-ghost btn-icon btn-sm"
                                      onClick={e => { e.stopPropagation(); onDeleteProof(item.id, proof.id) }}
                                      title="Delete proof"
                                      style={{ border: '1px solid #333' }}
                                    ><TrashIcon /></button>
                                    <button
                                      className="btn btn-ghost btn-icon btn-sm"
                                      onClick={e => { e.stopPropagation(); onAddProof(item.id, item.item_number) }}
                                      title="Add proof version"
                                      style={{ border: '1px solid #333' }}
                                    ><PlusIcon /></button>
                                  </div>
                                </td>
                              </tr>

                              {/* ── comment drawer ── */}
                              {openCommentDrawer === proof.id && (
                                <tr style={{ background: '#faf5fb' }}>
                                  <td colSpan={8} style={{ padding: 0, borderBottom: '1px solid #d5b6dd' }}>
                                    <div style={{ display: 'flex', alignItems: 'flex-start', gap: 0 }}>

                                      {/* ── left column: image area ── */}
                                      <div style={{ width: 280, flexShrink: 0, padding: '16px', borderRight: '1px solid #e8d8ef', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10 }}>
                                        {/* Click to View Proof link */}
                                        <a
                                          href={proof.url}
                                          target="_blank"
                                          rel="noopener noreferrer"
                                          style={{
                                            fontSize: 12, fontWeight: 600,
                                            color: '#000',
                                            textDecoration: 'none',
                                            cursor: proof.url ? 'pointer' : 'default',
                                          }}
                                        >Click to View Proof</a>

                                        {/* thumbnail */}
                                        {proof.image_url && (
                                          <a
                                            href={proof.url}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            style={{ display: 'block', cursor: proof.url ? 'pointer' : 'default' }}
                                          >
                                            <img
                                              src={proof.image_url}
                                              alt="Proof thumbnail"
                                              style={{ width: 248, borderRadius: 6, display: 'block', border: '1px solid #e8d8ef' }}
                                            />
                                          </a>
                                        )}

                                        {/* upload button */}
                                        <label style={{ cursor: 'pointer' }}>
                                          <input
                                            type="file"
                                            accept="image/*"
                                            style={{ display: 'none' }}
                                            onChange={async e => {
                                              const file = e.target.files?.[0]
                                              if (!file) return
                                              const path = `proofs/${proof.id}/${file.name}`
                                              const { error: upErr } = await supabase.storage.from('proof-images').upload(path, file, { upsert: true })
                                              if (upErr) { console.error('Upload failed:', upErr.message); return }
                                              const { data: { publicUrl } } = supabase.storage.from('proof-images').getPublicUrl(path)
                                              await onUpdateProof(item.id, proof.id, { image_url: publicUrl })
                                            }}
                                          />
                                          <span style={{
                                            display: 'inline-block', padding: '4px 12px', fontSize: 12, fontWeight: 600,
                                            border: '1px solid #c9a6d4', borderRadius: 6, color: '#c9a6d4',
                                            background: 'none', cursor: 'pointer',
                                          }}>+ Add Image</span>
                                        </label>
                                      </div>

                                      {/* ── right column: comments ── */}
                                      <div style={{ flex: 1, display: 'flex', flexDirection: 'column' }}>

                                        {/* comment input row */}
                                        <div style={{ display: 'flex', gap: 8, padding: '10px 16px', borderBottom: '1px solid #e8d8ef' }}>
                                          <input
                                            value={commentVal}
                                            onChange={e => setCommentVal(e.target.value)}
                                            onKeyDown={e => { if (e.key === 'Enter') handleCommentSubmit(proof.id) }}
                                            placeholder="Comments"
                                            style={{ flex: 1, background: 'var(--bg3)', border: '1px solid var(--border)', borderRadius: 6, padding: '5px 10px', fontSize: 13, color: 'var(--text)' }}
                                          />
                                          <button
                                            className="btn btn-primary btn-sm"
                                            onClick={() => handleCommentSubmit(proof.id)}
                                            style={{ fontSize: 13, minWidth: 68 }}
                                          >{submitLabel}</button>
                                        </div>

                                        {/* comment thread */}
                                        {(proofComments[proof.id] || []).map(c => {
                                          const authorName = c.profile?.name || 'Team'
                                          return (
                                            <div
                                              key={c.id}
                                              style={{
                                                display: 'flex', alignItems: 'center', gap: 10,
                                                padding: '8px 16px',
                                                borderBottom: '1px solid #e8d8ef',
                                              }}
                                            >
                                              <Avatar name={authorName} size={28} bg="#d5b6dd" />
                                              <span style={{ fontSize: 12, color: 'var(--text3)', flexShrink: 0 }}>
                                                {fmtCommentDate(c.created_at)}
                                              </span>
                                              <span style={{ fontSize: 13, color: 'var(--text)', flex: 1 }}>
                                                {c.body}
                                              </span>
                                              <button
                                                className="btn btn-ghost btn-icon btn-sm"
                                                onClick={() => deleteComment(proof.id, c.id)}
                                                title="Delete comment"
                                                style={{ color: 'var(--text3)', border: '1px solid #333', flexShrink: 0 }}
                                              ><TrashIcon /></button>
                                            </div>
                                          )
                                        })}

                                      </div>
                                    </div>
                                  </td>
                                </tr>
                              )}
                            </Fragment>
                          ))}
                          <tr style={{ background: '#f2eaf4' }}>
                            <td colSpan={8} style={{ padding: '8px 12px 8px 40px', borderTop: '1px solid #d5b6dd' }}>
                              <button
                                className="btn btn-sm"
                                onClick={e => { e.stopPropagation(); onAddProof(item.id, item.item_number) }}
                                style={{ background: 'none', color: '#d5b6dd', fontSize: 12, fontWeight: 600, border: '1px solid #d5b6dd' }}
                              >+</button>
                            </td>
                          </tr>
                        </tbody>
                      </table>
                    </td>
                  </tr>
                )}
              </Fragment>
            )
          })}

          {/* inline add row */}
          {addingRow !== null && (
            <tr style={{ background: 'var(--accent-glow)', borderTop: '1px solid var(--border)' }}>
              <td style={{ padding: '7px 4px 7px 12px', width: 25 }} />
              <td />
              <td style={{ padding: '7px 12px' }}>
                <input
                  ref={addInputRef}
                  value={addingRow.name}
                  onChange={e => setAddingRow(r => ({ ...r, name: e.target.value }))}
                  placeholder="Item name…"
                  onKeyDown={handleKeyDown}
                  style={{ width: '100%', background: 'var(--bg3)', border: '1px solid var(--border)', borderRadius: 6, padding: '3px 7px', color: 'var(--text)', fontSize: 13 }}
                />
              </td>
              <td />
              <td style={{ padding: '7px 12px' }}>
                <input
                  type="date"
                  value={addingRow.scheduled_date}
                  onChange={e => setAddingRow(r => ({ ...r, scheduled_date: e.target.value }))}
                  onKeyDown={handleKeyDown}
                  style={{ background: 'var(--bg3)', border: '1px solid var(--border)', borderRadius: 6, padding: '3px 7px', color: 'var(--text)', fontSize: 13 }}
                />
              </td>
              <td style={{ padding: '7px 10px 7px 4px', whiteSpace: 'nowrap' }}>
                <div style={{ display: 'flex', gap: 4 }}>
                  <button className="btn btn-primary btn-sm" onClick={commitAdd}>Save</button>
                  <button className="btn btn-ghost btn-icon btn-sm" onClick={() => setAddingRow(null)} style={{ color: 'var(--text3)' }}>✕</button>
                </div>
              </td>
            </tr>
          )}

          {/* add item button */}
          <tr style={{ background: '#e6f8fc' }}>
            <td colSpan={6} style={{ padding: '8px 12px 8px 40px', borderTop: '1px solid var(--border)' }}>
              <button className="btn btn-sm" onClick={startAdd} style={{ background: 'none', color: '#89bac9', fontSize: 12, fontWeight: 600, border: '1px solid #89bac9' }}>
                +
              </button>
            </td>
          </tr>
        </tbody>
      </table>

    </div>
  )
}

function TaskDrawer({ projectId, tasks, profiles, onSaveTask, onAddTask, onDeleteTask, onReorder, currentCycle, projectCycleTag, onStampProject }) {
  const [dragIdx,    setDragIdx]    = useState(null)
  const [dragOverIdx, setDragOverIdx] = useState(null)
  const [addingRow,  setAddingRow]  = useState(null) // null | { note, status_note, assigned_to }
  const addInputRef = useRef(null)

  useEffect(() => {
    if (addingRow !== null) addInputRef.current?.focus()
  }, [addingRow])

  function startAdd() {
    setAddingRow({ note: '', status_note: '', assigned_to: null })
  }

  async function commitAdd() {
    const note = addingRow?.note?.trim()
    if (!note) { setAddingRow(null); return }
    await onAddTask(projectId, {
      note,
      status_note: addingRow.status_note?.trim() || null,
      assigned_to: addingRow.assigned_to || null,
    })
    setAddingRow(null)
  }

  function handleDragStart(e, idx) {
    e.dataTransfer.effectAllowed = 'move'
    setDragIdx(idx)
  }

  function handleDragOver(e, idx) {
    e.preventDefault()
    setDragOverIdx(idx)
  }

  function handleDrop(toIdx) {
    if (dragIdx === null || dragIdx === toIdx) { setDragIdx(null); setDragOverIdx(null); return }
    const reordered = [...tasks]
    const [moved] = reordered.splice(dragIdx, 1)
    reordered.splice(toIdx, 0, moved)
    onReorder(projectId, reordered)
    setDragIdx(null)
    setDragOverIdx(null)
  }

  const [assignOpen, setAssignOpen] = useState(false)
  const addAssignRef = useRef(null)
  const addAssignee  = profiles.find(p => p.id === addingRow?.assigned_to)

  useEffect(() => {
    if (!assignOpen) return
    function handleClick(e) {
      if (addAssignRef.current && !addAssignRef.current.contains(e.target)) setAssignOpen(false)
    }
    document.addEventListener('mousedown', handleClick)
    return () => document.removeEventListener('mousedown', handleClick)
  }, [assignOpen])

  return (
    <div style={{
      background: '#f7fff5',
      '--text': '#333',
      '--text2': '#333',
      '--text3': '#333',
      '--border': '#333',
      '--border2': '#333',
    }}>
      <table style={{ width: '100%', borderCollapse: 'collapse' }}>
        <thead>
          <tr>
            <th style={{ width: 25, padding: '6px 4px 6px 12px', background: '#9dc691', borderTop: 'none', borderBottom: 'none' }} />
            <th style={{ width: 65, background: '#9dc691', borderTop: 'none', borderBottom: 'none' }} />
            <th style={{ width: 36, background: '#9dc691', color: '#fff', fontSize: 11, fontWeight: 600, letterSpacing: '0.07em', textTransform: 'uppercase', textAlign: 'center', borderTop: 'none', borderBottom: 'none' }}>Cycle</th>
            <th style={{ width: 200, padding: '6px 12px', textAlign: 'left', fontSize: 11, fontWeight: 600, letterSpacing: '0.07em', textTransform: 'uppercase', color: '#fff', background: '#9dc691', borderTop: 'none', borderBottom: 'none' }}>Task</th>
            <th style={{ padding: '6px 12px', textAlign: 'left', fontSize: 11, fontWeight: 600, letterSpacing: '0.07em', textTransform: 'uppercase', color: '#fff', background: '#9dc691', borderTop: 'none', borderBottom: 'none' }}>Note</th>
            <th style={{ width: 90, padding: '6px 12px', textAlign: 'left', fontSize: 11, fontWeight: 600, letterSpacing: '0.07em', textTransform: 'uppercase', color: '#fff', background: '#9dc691', borderTop: 'none', borderBottom: 'none' }}>Status</th>
            <th style={{ width: 75, padding: '6px 12px', textAlign: 'left', fontSize: 11, fontWeight: 600, letterSpacing: '0.07em', textTransform: 'uppercase', color: '#fff', background: '#9dc691', borderTop: 'none', borderBottom: 'none' }}>Assigned</th>
            <th style={{ padding: '6px 12px', textAlign: 'left', fontSize: 11, fontWeight: 600, letterSpacing: '0.07em', textTransform: 'uppercase', color: '#fff', background: '#9dc691', borderTop: 'none', borderBottom: 'none' }}>Updated</th>
            <th style={{ width: 225, background: '#9dc691', borderTop: 'none', borderBottom: 'none' }} />
          </tr>
        </thead>
        <tbody>
          {tasks.length === 0 && addingRow === null && (
            <tr>
              <td colSpan={9} style={{ padding: '12px 16px', color: 'var(--text3)', fontSize: 13 }}>
                No tasks yet.
              </td>
            </tr>
          )}
          {tasks.map((task, idx) => (
            <DrawerTaskRow
              key={task.id}
              task={task}
              profiles={profiles}
              onSave={(taskId, updates) => onSaveTask(projectId, taskId, updates)}
              onAdd={() => setAddingRow({ note: '', status_note: '', assigned_to: null })}
              onDelete={taskId => onDeleteTask(projectId, taskId)}
              isDragging={dragIdx === idx}
              isDragTarget={dragOverIdx === idx && dragIdx !== null && dragIdx !== idx}
              onDragStart={e => handleDragStart(e, idx)}
              onDragOver={e => handleDragOver(e, idx)}
              onDrop={() => handleDrop(idx)}
              currentCycle={currentCycle}
              projectCycleTag={projectCycleTag}
              onStamp={() => onStampProject(projectId)}
            />
          ))}

          {/* inline add row */}
          {addingRow !== null && (
            <tr style={{ background: 'var(--accent-glow)' }}>
              <td style={{ padding: '7px 4px 7px 12px', width: 25 }} />
              <td style={{ width: 65 }} />
              <td style={{ width: 36 }} />
              <td className="td-main">
                <textarea
                  ref={addInputRef}
                  value={addingRow.note}
                  onChange={e => { setAddingRow(r => ({ ...r, note: e.target.value })); e.target.style.height = 'auto'; e.target.style.height = e.target.scrollHeight + 'px' }}
                  placeholder="Task description…"
                  onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); commitAdd() } if (e.key === 'Escape') setAddingRow(null) }}
                  style={{ width: '100%', background: 'var(--bg3)', border: '1px solid var(--border)', borderRadius: 6, padding: '3px 7px', color: 'var(--text)', fontSize: 13, resize: 'none', lineHeight: '1.4', boxSizing: 'border-box', overflow: 'hidden', minHeight: '28px' }}
                />
              </td>
              <td>
                <textarea
                  value={addingRow.status_note}
                  onChange={e => { setAddingRow(r => ({ ...r, status_note: e.target.value })); e.target.style.height = 'auto'; e.target.style.height = e.target.scrollHeight + 'px' }}
                  placeholder="Note…"
                  onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); commitAdd() } if (e.key === 'Escape') setAddingRow(null) }}
                  style={{ width: '100%', background: 'var(--bg3)', border: '1px solid var(--border)', borderRadius: 6, padding: '3px 7px', color: 'var(--text)', fontSize: 13, resize: 'none', lineHeight: '1.4', boxSizing: 'border-box', overflow: 'hidden', minHeight: '28px' }}
                />
              </td>
              <td />
              <td style={{ position: 'relative' }} ref={addAssignRef}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                  {addAssignee
                    ? <Avatar name={addAssignee.name} size={24} />
                    : <div style={{ width: 24, height: 24, borderRadius: '50%', border: '1.5px dashed var(--border2)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text3)', fontSize: 13 }}>?</div>
                  }
                  <button
                    className="btn btn-ghost btn-icon btn-sm"
                    onClick={() => setAssignOpen(v => !v)}
                    style={{ padding: '1px 3px', fontSize: 13, lineHeight: 1, color: 'var(--text3)' }}
                  >+</button>
                </div>
                {assignOpen && (
                  <div style={{
                    position: 'absolute', top: '100%', left: 0, zIndex: 200,
                    background: 'var(--bg2)', border: '1px solid var(--border)',
                    borderRadius: 8, boxShadow: 'var(--shadow-lg)',
                    minWidth: 150, padding: '4px 0',
                  }}>
                    {profiles.map(p => (
                      <div
                        key={p.id}
                        onClick={() => { setAddingRow(r => ({ ...r, assigned_to: p.id })); setAssignOpen(false) }}
                        style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '6px 12px', cursor: 'pointer', fontSize: 13, color: 'var(--text2)' }}
                      >
                        <Avatar name={p.name} size={20} />
                        {p.name}
                      </div>
                    ))}
                  </div>
                )}
              </td>
              <td />
              <td style={{ padding: '7px 10px 7px 4px', whiteSpace: 'nowrap' }}>
                <div style={{ display: 'flex', gap: 4 }}>
                  <button className="btn btn-primary btn-sm" onClick={commitAdd}>Save</button>
                  <button className="btn btn-ghost btn-icon btn-sm" onClick={() => setAddingRow(null)} style={{ color: 'var(--text3)' }}>✕</button>
                </div>
              </td>
            </tr>
          )}

          {/* add task button */}
          <tr style={{ background: '#f7fff5' }}>
            <td colSpan={9} style={{ padding: '8px 12px 8px 40px', borderTop: '1px solid var(--border)' }}>
              <button
                className="btn btn-sm"
                onClick={startAdd}
                style={{ background: 'none', color: '#9dc691', fontSize: 12, fontWeight: 600, border: '1px solid #9dc691' }}
              >+</button>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  )
}

// ── LIST VIEW ────────────────────────────────────────────────────────────
// Quick-filter circle — same look as the client circle in the Calendar list. Filled = that filter is on.
function FilterDot({ active, label, onClick }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      title={active ? 'Back to previous list' : `Show only ${label}`}
      style={{
        width: 14, height: 14, borderRadius: '50%', flexShrink: 0,
        border: '1.5px solid var(--text3)', cursor: 'pointer', padding: 0,
        background: active ? 'var(--text3)' : 'transparent',
      }}
    />
  )
}
function ListRow({ p, clients, products, onSaveProject, onSaveStatus, onSaveUrl, onArchive, onDeleteRequest, onEdit, quickFilter, onQuickFilter, isDragging, isDragTarget, onDragStart, onDragOver, onDrop, onDragEnd }) {
  const [editField, setEditField] = useState(null)
  const [editVal,   setEditVal]   = useState('')
  const editValRef = useRef('')
  const [urlOpen,  setUrlOpen]  = useState(false)
  const [urlDraft, setUrlDraft] = useState('')
  const urlInputRef   = useRef(null)
  const urlPopoverRef = useRef(null)

  // URL popover — same pattern as CashFlow.jsx
  useEffect(() => {
    if (!urlOpen) return
    setUrlDraft(p.url || '')
    setTimeout(() => urlInputRef.current?.focus(), 0)
    function handleClick(e) {
      if (urlPopoverRef.current && !urlPopoverRef.current.contains(e.target)) setUrlOpen(false)
    }
    document.addEventListener('mousedown', handleClick)
    return () => document.removeEventListener('mousedown', handleClick)
  }, [urlOpen])

  async function commitUrl() {
    setUrlOpen(false)
    await onSaveUrl(p.id, urlDraft.trim())
  }

  function startEdit(field, val) { setEditField(field); setEditVal(val ?? ''); editValRef.current = val ?? '' }

  function commit() {
    const field = editField
    setEditField(null)
    const trimmed = editValRef.current.trim()
    onSaveProject(p.id, { [field]: trimmed || null })
  }

  function handleKeyDown(e) {
    if (e.key === 'Enter') e.target.blur()
    if (e.key === 'Escape') setEditField(null)
  }

  const tdStyle  = { padding: '5px 8px', verticalAlign: 'middle' }
  const inStyle  = { fontSize: 12, fontFamily: 'DM Mono, monospace', border: '1px solid var(--accent)', borderRadius: 4, padding: '2px 6px', background: 'rgba(255,255,255,0.88)', outline: 'none' }
  const selStyle = { fontSize: 12, border: '1px solid var(--border)', borderRadius: 4, padding: '2px 4px', background: 'var(--bg)', color: 'var(--text)', cursor: 'pointer' }

  return (
    <tr
      style={{
        borderBottom: '1px solid var(--border)',
        opacity: isDragging ? 0.4 : 1,
        outline: isDragTarget ? '2px solid var(--accent)' : undefined,
        outlineOffset: -2,
      }}
      onMouseEnter={e => e.currentTarget.style.background = 'var(--bg2)'}
      onMouseLeave={e => e.currentTarget.style.background = 'transparent'}
      onDragOver={onDragOver}
      onDrop={onDrop}
    >
      {/* Only the handle is draggable, so dropdowns and inline edits keep working */}
      <td
        draggable
        onDragStart={onDragStart}
        onDragEnd={onDragEnd}
        title="Drag to reorder"
        style={{ padding: '5px 4px 5px 10px', width: 24, cursor: 'grab', color: 'var(--text3)', fontSize: 14, userSelect: 'none', verticalAlign: 'middle' }}
      >⠿</td>
      <td style={{ ...tdStyle, fontFamily: 'DM Mono, monospace', fontSize: 12 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          {p.client_id
            ? <FilterDot active={quickFilter.client === p.client_id} label={p.client?.alias || p.client?.company || 'this client'} onClick={() => onQuickFilter('client', p.client_id)} />
            : <span style={{ width: 14, flexShrink: 0 }} />}
          <select value={p.client_id || ''} onChange={e => onSaveProject(p.id, { client_id: e.target.value || null })} style={selStyle}>
            <option value="">—</option>
            {clients.map(c => <option key={c.id} value={c.id}>{c.alias || c.company}</option>)}
          </select>
        </div>
      </td>
      <td style={{ ...tdStyle, minWidth: 140 }}>
        {editField === 'name' ? (
          <input autoFocus value={editVal} style={{ ...inStyle, width: 200 }}
            onChange={e => { setEditVal(e.target.value); editValRef.current = e.target.value }}
            onBlur={commit} onKeyDown={handleKeyDown} />
        ) : (
          <span onClick={() => startEdit('name', p.name)} style={{ cursor: 'text', fontSize: 13 }}>
            {p.name || <em style={{ color: 'var(--text3)' }}>—</em>}
          </span>
        )}
      </td>
      <td style={{ ...tdStyle, fontFamily: 'DM Mono, monospace', fontSize: 12 }}>
        {editField === 'project_number' ? (
          <input autoFocus value={editVal} style={{ ...inStyle, width: 80 }}
            onChange={e => { setEditVal(e.target.value); editValRef.current = e.target.value }}
            onBlur={commit} onKeyDown={handleKeyDown} />
        ) : (
          <span onClick={() => startEdit('project_number', p.project_number)} style={{ cursor: 'text' }}>
            {p.project_number || <em style={{ color: 'var(--text3)' }}>—</em>}
          </span>
        )}
      </td>
      <td style={tdStyle}>
        <select value={p.product_type || ''} onChange={e => onSaveProject(p.id, { product_type: e.target.value || null })} style={selStyle}>
          <option value="">—</option>
          {products.map(pr => <option key={pr.type} value={pr.type}>{pr.type}</option>)}
        </select>
      </td>
      <td style={tdStyle}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <span style={{ width: 8, height: 8, borderRadius: '50%', background: CATEGORY_COLORS[p.category] || '#ccc', flexShrink: 0 }} />
          <select value={p.category || ''} onChange={e => onSaveProject(p.id, { category: e.target.value || null })} style={selStyle}>
            <option value="">—</option>
            {CATEGORY_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </div>
      </td>
      <td style={tdStyle}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <FilterDot active={quickFilter.work === (p.work_status || 'Open')} label={`Work: ${p.work_status || 'Open'}`} onClick={() => onQuickFilter('work', p.work_status || 'Open')} />
          <select value={p.work_status || 'Open'} onChange={e => onSaveStatus(p.id, 'work_status', e.target.value)} title="Work status" style={selStyle}>
            {PROJECT_WORK_STATUSES.map(s => <option key={s} value={s}>{s}</option>)}
          </select>
        </div>
      </td>
      <td style={tdStyle}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <FilterDot active={quickFilter.financial === (p.financial_status || 'Open')} label={`Financial: ${p.financial_status || 'Open'}`} onClick={() => onQuickFilter('financial', p.financial_status || 'Open')} />
          <select value={p.financial_status || 'Open'} onChange={e => onSaveStatus(p.id, 'financial_status', e.target.value)} title="Financial status" style={selStyle}>
            {PROJECT_FINANCIAL_STATUSES.map(s => <option key={s} value={s}>{s}</option>)}
          </select>
        </div>
      </td>
      {/* Chk stamp — same as Calendar / Billing / CashFlow: green today, blue under 30 days, red 30+ */}
      <td
        style={{ ...tdStyle, width: 60, textAlign: 'center', cursor: 'pointer', whiteSpace: 'nowrap', userSelect: 'none' }}
        onClick={e => onSaveStatus(p.id, 'checked_at', e.shiftKey ? null : new Date().toISOString())}
        title="Click to check · Shift-click to clear"
      >
        {(() => {
          if (!p.checked_at) return <span style={{ color: 'var(--text3)' }}>—</span>
          const d = new Date(p.checked_at)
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
      {/* Multi-line note — shared NoteCell, saves on click-away. overflowWrap keeps long links from stretching the table */}
      <td style={{ ...tdStyle, minWidth: 136, maxWidth: 320, fontSize: 13, overflowWrap: 'anywhere' }}>
        <NoteCell value={p.note} onSave={text => onSaveStatus(p.id, 'note', text.trim())} textColor="var(--text)" />
      </td>
      {/* Hot — same dot as the Calendar list: red = hot, green = normal */}
      <td style={{ ...tdStyle, textAlign: 'center', whiteSpace: 'nowrap' }}>
        <button
          onClick={() => onSaveStatus(p.id, 'is_hot', !p.is_hot)}
          title={p.is_hot ? 'Hot — click for Normal' : 'Normal — click for Hot'}
          style={{
            width: 13, height: 13, borderRadius: '50%', padding: 0,
            border: 'none', cursor: 'pointer', verticalAlign: 'middle',
            background: p.is_hot ? '#e05252' : '#6ab04c',
          }} />
      </td>
      <td style={{ ...tdStyle, whiteSpace: 'nowrap', position: 'relative' }} ref={urlPopoverRef}>
        <div style={{ display: 'inline-flex', gap: 4, verticalAlign: 'middle' }}>
          <button style={ICON_BTN} onClick={() => setUrlOpen(v => !v)} title="Edit URL">
            <EditLinkIcon />
          </button>
          <a
            href={p.url || undefined}
            target="_blank"
            rel="noopener noreferrer"
            onClick={e => { if (!p.url) e.preventDefault() }}
            title={p.url || 'No URL set'}
            style={{
              ...ICON_BTN, textDecoration: 'none', padding: '3px 6px',
              opacity: p.url ? 1 : 0.35,
              pointerEvents: p.url ? 'auto' : 'none',
              background: p.url ? '#22c55e' : undefined,
              color: p.url ? '#fff' : undefined,
              borderColor: p.url ? '#22c55e' : undefined,
            }}
          >
            <ExternalLinkIcon />
          </a>
        </div>
        {/* Opens to the left, inside the row — the table's scroll wrapper would clip a popover below the last row */}
        {urlOpen && (
          <div style={{
            position: 'absolute', right: '100%', top: '50%', transform: 'translateY(-50%)', zIndex: 300,
            background: 'var(--bg2)', border: '1px solid var(--border)',
            borderRadius: 8, boxShadow: '0 4px 18px rgba(0,0,0,0.18)',
            padding: 4, minWidth: 320, display: 'flex', gap: 6, alignItems: 'center',
          }}>
            <input
              ref={urlInputRef}
              value={urlDraft}
              onChange={e => setUrlDraft(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter') commitUrl(); if (e.key === 'Escape') setUrlOpen(false) }}
              placeholder="https://…"
              style={{ flex: 1, fontSize: 12, padding: '3px 7px', border: '1px solid var(--border)', borderRadius: 4, background: 'var(--bg)', color: 'var(--text)', outline: 'none' }}
            />
            <button className="btn btn-primary btn-sm" onClick={commitUrl}>Save</button>
          </div>
        )}
      </td>
      <td style={{ ...tdStyle, whiteSpace: 'nowrap' }}>
        <div style={{ display: 'flex', gap: 2, alignItems: 'center' }}>
          <button className="btn btn-ghost btn-icon btn-sm" title="Edit" onClick={() => onEdit(p)}>✏️</button>
          <button className="btn btn-ghost btn-icon btn-sm" title={p.archived ? 'Restore' : 'Archive'} onClick={() => onArchive(p)}>
            {p.archived ? <RestoreIcon /> : <ArchiveIcon />}
          </button>
          <button className="btn btn-ghost btn-icon btn-sm" title="Delete" onClick={() => onDeleteRequest(p.id)} style={{ color: 'var(--red)' }}>
            <TrashIcon />
          </button>
        </div>
      </td>
    </tr>
  )
}

function ListView({ projects, clients, products, confirmDelete, onSaveProject, onSaveStatus, onSaveUrl, onArchive, onDeleteRequest, onDeleteCancel, onDeleteConfirm, onEdit, onAdd, quickFilter, onQuickFilter, onReorder, onCheckAll, onClearChecks }) {
  const [sortField, setSortField] = useState(() => localStorage.getItem('cf_list_sort') || 'alias') // 'manual' = dragged order
  const [sortDir,   setSortDir]   = useState(() => localStorage.getItem('cf_list_sort_dir') || 'asc')
  const [dragId,     setDragId]     = useState(null)
  const [dragOverId, setDragOverId] = useState(null)

  useEffect(() => {
    localStorage.setItem('cf_list_sort',     sortField)
    localStorage.setItem('cf_list_sort_dir', sortDir)
  }, [sortField, sortDir])

  function toggleSort(field) {
    if (field === 'manual') { setSortField('manual'); setSortDir('asc'); return }
    if (sortField === field) setSortDir(d => d === 'asc' ? 'desc' : 'asc')
    else { setSortField(field); setSortDir('asc') }
  }

  const sorted = useMemo(() => {
    if (sortField === 'manual') return projects // already in sort_order
    return [...projects].sort((a, b) => {
      if (sortField === 'number') {
        const va = parseInt(a.project_number, 10) || 0
        const vb = parseInt(b.project_number, 10) || 0
        return sortDir === 'asc' ? va - vb : vb - va
      }
      if (sortField === 'is_hot') { // first click puts hot on top
        const diff = (b.is_hot ? 1 : 0) - (a.is_hot ? 1 : 0)
        return sortDir === 'asc' ? diff : -diff
      }
      if (sortField === 'checked_at') {
        const ta = a.checked_at ? new Date(a.checked_at).getTime() : 0 // never checked sorts as oldest
        const tb = b.checked_at ? new Date(b.checked_at).getTime() : 0
        return sortDir === 'asc' ? ta - tb : tb - ta
      }
      if (sortField === 'work_status' || sortField === 'financial_status') {
        const order = sortField === 'work_status' ? PROJECT_WORK_STATUSES : PROJECT_FINANCIAL_STATUSES
        const ia = order.indexOf(a[sortField] || 'Open')
        const ib = order.indexOf(b[sortField] || 'Open')
        return sortDir === 'asc' ? ia - ib : ib - ia
      }
      let va = '', vb = ''
      if (sortField === 'alias')    { va = a.client?.alias || ''; vb = b.client?.alias || '' }
      else if (sortField === 'name')     { va = a.name || ''; vb = b.name || '' }
      else if (sortField === 'product')  { va = a.product_type || ''; vb = b.product_type || '' }
      else if (sortField === 'category') { va = a.category || ''; vb = b.category || '' }
      return sortDir === 'asc' ? va.localeCompare(vb) : vb.localeCompare(va)
    })
  }, [projects, sortField, sortDir])

  function thProps(field) {
    return {
      onClick: () => toggleSort(field),
      style: {
        padding: '8px 8px', fontSize: 11, fontWeight: 700,
        textTransform: 'uppercase', letterSpacing: '0.06em',
        color: sortField === field ? 'var(--accent)' : 'var(--text3)',
        cursor: 'pointer', userSelect: 'none', textAlign: 'left', whiteSpace: 'nowrap',
      },
    }
  }

  function handleDragStart(e, id) {
    e.dataTransfer.effectAllowed = 'move'
    e.dataTransfer.setData('text/plain', id)
    const row = e.currentTarget.closest('tr')
    if (row) e.dataTransfer.setDragImage(row, 12, row.offsetHeight / 2)
    setDragId(id)
  }

  function handleDragOver(e, id) {
    if (!dragId) return
    e.preventDefault()
    if (dragOverId !== id) setDragOverId(id)
  }

  function resetDrag() { setDragId(null); setDragOverId(null) }

  function handleDrop(e, toId) {
    if (!dragId) return
    e.preventDefault()
    const from = sorted.findIndex(p => p.id === dragId)
    const to   = sorted.findIndex(p => p.id === toId)
    resetDrag()
    if (from === -1 || to === -1 || from === to) return
    // Dragging while sorted by a column would replace the saved order with what's on screen, so ask first
    if (sortField !== 'manual' && !window.confirm('Save the order on screen as your own order?\n\nThis replaces the order you set by dragging before.')) return
    const reordered = [...sorted]
    const [moved] = reordered.splice(from, 1)
    reordered.splice(to, 0, moved)
    onReorder(reordered)
    toggleSort('manual')
  }

  // Chk header buttons — rows on screen only
  const isToday      = ts => !!ts && new Date(ts).toDateString() === new Date().toDateString() // local day
  const checkedIds   = projects.filter(p => p.checked_at).map(p => p.id)
  const uncheckedIds = projects.filter(p => !isToday(p.checked_at)).map(p => p.id)
  const chkBtn = {
    marginLeft: 4, width: 16, height: 16, padding: 0, borderRadius: 4,
    border: '1px solid var(--border)', background: 'var(--bg2)', color: 'var(--text2)',
    cursor: 'pointer', fontSize: 11, lineHeight: 1, verticalAlign: 'middle',
  }

  function ind(field) { return sortField === field ? (sortDir === 'asc' ? ' ▲' : ' ▼') : '' }

  return (
    <div style={{ overflowX: 'auto' }}>
      <table style={{ width: '100%', borderCollapse: 'collapse' }}>
        <thead>
          <tr style={{ borderBottom: '2px solid var(--border)' }}>
            <th {...thProps('manual')} title="Sort by your dragged order" style={{ ...thProps('manual').style, width: 24, padding: '8px 4px 8px 10px', fontSize: 14 }}>⠿</th>
            <th {...thProps('alias')}>Alias{ind('alias')}</th>
            <th {...thProps('name')}>Project{ind('name')}</th>
            <th {...thProps('number')}>Number{ind('number')}</th>
            <th {...thProps('product')}>Product{ind('product')}</th>
            <th {...thProps('category')}>Category{ind('category')}</th>
            <th {...thProps('work_status')}>Work{ind('work_status')}</th>
            <th {...thProps('financial_status')}>Financial{ind('financial_status')}</th>
            <th {...thProps('checked_at')} style={{ ...thProps('checked_at').style, textAlign: 'center' }}>
              Chk{ind('checked_at')}
              {uncheckedIds.length > 0 && (
                <button
                  type="button"
                  onClick={e => { e.stopPropagation(); onCheckAll(uncheckedIds) }}
                  title={`Check all in this list for today (${uncheckedIds.length})`}
                  aria-label="Check all in this list for today"
                  style={chkBtn}
                >✓</button>
              )}
              {checkedIds.length > 0 && (
                <button
                  type="button"
                  onClick={e => { e.stopPropagation(); onClearChecks(checkedIds) }}
                  title={`Clear all Chk dates in this list (${checkedIds.length})`}
                  aria-label="Clear all Chk dates in this list"
                  style={chkBtn}
                >×</button>
              )}
            </th>
            <th style={{ ...thProps('note').style, cursor: 'default' }}>Note</th>
            <th {...thProps('is_hot')} style={{ ...thProps('is_hot').style, textAlign: 'center' }}>Hot{ind('is_hot')}</th>
            <th style={{ ...thProps('url').style, cursor: 'default' }}>URL</th>
            <th style={{ padding: '8px 10px' }}>
              <button className="btn btn-ghost btn-sm" onClick={onAdd}
                style={{ fontSize: 14, padding: '0 8px', color: 'var(--accent)', fontWeight: 700, lineHeight: 1.4 }}>+</button>
            </th>
          </tr>
        </thead>
        <tbody>
          {sorted.map(p =>
            confirmDelete === p.id ? (
              <tr key={p.id} style={{ background: 'var(--red-bg)' }}>
                <td /><td /><td />
                <td colSpan={9} style={{ padding: '10px 16px', color: 'var(--text2)', fontSize: 13 }}>
                  Delete <strong>{p.name}</strong>? This cannot be undone.
                </td>
                <td style={{ whiteSpace: 'nowrap', padding: '10px 16px' }}>
                  <button className="btn btn-sm" style={{ background: 'var(--red)', color: '#fff', marginRight: 6 }} onClick={() => onDeleteConfirm(p.id)}>Delete</button>
                  <button className="btn btn-ghost btn-sm" onClick={onDeleteCancel}>Cancel</button>
                </td>
              </tr>
            ) : (
              <ListRow key={p.id} p={p} clients={clients} products={products}
                onSaveProject={onSaveProject} onSaveStatus={onSaveStatus} onSaveUrl={onSaveUrl} onArchive={onArchive}
                onDeleteRequest={onDeleteRequest} onEdit={onEdit}
                quickFilter={quickFilter} onQuickFilter={onQuickFilter}
                isDragging={dragId === p.id}
                isDragTarget={dragOverId === p.id && dragId !== null && dragId !== p.id}
                onDragStart={e => handleDragStart(e, p.id)}
                onDragOver={e => handleDragOver(e, p.id)}
                onDrop={e => handleDrop(e, p.id)}
                onDragEnd={resetDrag} />
            )
          )}
        </tbody>
      </table>
    </div>
  )
}

export default function ProjectsPage() {
  useEffect(() => { document.title = 'Projects' }, [])
  const [projects, setProjects]           = useState([])
  const [clients, setClients]             = useState([])
  const [productMap, setProductMap]       = useState({}) // { type: name }
  const [products, setProducts]           = useState([]) // [{ type, name }]
  const [profiles, setProfiles]           = useState([])
  const [loading, setLoading]             = useState(true)
  const [tab, setTab]                     = useState('work')
  const [viewMode, setViewMode]           = useState(() => localStorage.getItem('cf_view_mode') || 'client')
  const [editProject, setEditProject]     = useState(null)
  const [search, setSearch]               = useState('')
  const [showArchived, setShowArchived]   = useState(false)
  const [showComplete, setShowComplete]   = useState(false) // List only; not persisted, so complete projects start hidden
  const [confirmDelete, setConfirmDelete] = useState(null)
  const [searchParams]                    = useSearchParams()
  const [clientFilter, setClientFilter]   = useState(() => searchParams.get('client') || localStorage.getItem('cf_client_filter') || '')
  const [categoryFilter, setCategoryFilter]   = useState(() => localStorage.getItem('cf_category_filter') || '')  // List only
  const [hotFilter, setHotFilter]             = useState(() => localStorage.getItem('cf_hot_filter') === '1')     // List only
  const [workFilter, setWorkFilter]           = useState(() => (localStorage.getItem('cf_work_filter') || '').replace('__none__', 'Open'))      // List only
  const [financialFilter, setFinancialFilter] = useState(() => (localStorage.getItem('cf_financial_filter') || '').replace('__none__', 'Open')) // List only
  const [addingRow, setAddingRow]         = useState(null) // null | { client_id, name, product_type }
  const [expandedRows, setExpandedRows]         = useState(() => { try { return JSON.parse(localStorage.getItem('cf_open_tasks') || '{}') } catch { return {} } })
  const [expandedItemRows, setExpandedItemRows] = useState(() => { try { return JSON.parse(localStorage.getItem('cf_open_items') || '{}') } catch { return {} } })
  const [projectTasks, setProjectTasks]         = useState({}) // { [projectId]: Task[] }
  const [projectItems, setProjectItems]         = useState({}) // { [projectId]: Item[] }
  const [loadedProjects, setLoadedProjects]     = useState(new Set())
  const [projectsWithTasks, setProjectsWithTasks] = useState(new Set())
  const [projectsWithItems, setProjectsWithItems] = useState(new Set())
  const [loadedItemProjects, setLoadedItemProjects] = useState(new Set())
  const [expandedProofRows, setExpandedProofRows]   = useState(() => { try { return JSON.parse(localStorage.getItem('cf_open_proofs') || '{}') } catch { return {} } })
  const [itemProofs, setItemProofs]                 = useState({}) // { [itemId]: Proof[] }
  const [loadedProofItems, setLoadedProofItems]     = useState(new Set())
  const [currentCycle, setCurrentCycle]             = useState('A')
  const addInputRef = useRef(null)
  const statusInFlightRef = useRef(new Set())
  const reorderQueueRef   = useRef(Promise.resolve())
  const navigate = useNavigate()
  const isAdding = addingRow !== null

  useEffect(() => {
    localStorage.setItem('cf_view_mode',     viewMode)
    localStorage.setItem('cf_client_filter', clientFilter)
    localStorage.setItem('cf_category_filter',  categoryFilter)
    localStorage.setItem('cf_hot_filter',       hotFilter ? '1' : '0')
    localStorage.setItem('cf_work_filter',      workFilter)
    localStorage.setItem('cf_financial_filter', financialFilter)
    localStorage.setItem('cf_open_tasks',    JSON.stringify(expandedRows))
    localStorage.setItem('cf_open_items',    JSON.stringify(expandedItemRows))
    localStorage.setItem('cf_open_proofs',   JSON.stringify(expandedProofRows))
  }, [viewMode, clientFilter, categoryFilter, hotFilter, workFilter, financialFilter, expandedRows, expandedItemRows, expandedProofRows])

  // Hydrate drawers restored open from localStorage. Fetches normally run only on
  // the closed->open toggle transition, so drawers that mount already-open never load.
  useEffect(() => {
    if (isDemo) return
    let cancelled = false
    async function hydrate() {
      const taskIds  = Object.keys(expandedRows).filter(id => expandedRows[id])
      const itemIds  = Object.keys(expandedItemRows).filter(id => expandedItemRows[id])
      const proofIds = Object.keys(expandedProofRows).filter(id => expandedProofRows[id])
      await Promise.all([
        ...taskIds.map(async projectId => {
          const { data } = await supabase
            .from('tasks')
            .select('*, updater:profiles!tasks_updated_by_fkey(name)')
            .eq('project_id', projectId)
            .order('sort_order')
            .order('created_at')
          if (cancelled) return
          setProjectTasks(prev => ({ ...prev, [projectId]: data || [] }))
          setLoadedProjects(prev => new Set([...prev, projectId]))
        }),
        ...itemIds.map(async projectId => {
          const { data } = await supabase
            .from('project_items')
            .select('id, item_number, name, scheduled_date, status, sort_order, note, is_hot')
            .eq('project_id', projectId)
            .order('sort_order', { ascending: true, nullsFirst: false })
            .order('item_number')
          if (cancelled) return
          setProjectItems(prev => ({ ...prev, [projectId]: data || [] }))
          setLoadedItemProjects(prev => new Set([...prev, projectId]))
        }),
        ...proofIds.map(async itemId => {
          const { data } = await supabase
            .from('proofs')
            .select('*')
            .eq('item_id', itemId)
            .order('version', { ascending: true })
          if (cancelled) return
          setItemProofs(prev => ({ ...prev, [itemId]: data || [] }))
          setLoadedProofItems(prev => new Set([...prev, itemId]))
        }),
      ])
    }
    hydrate()
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    let isMounted = true
    async function fetchData() {
      setLoading(true)
      if (isDemo) {
        if (isMounted) { setProjects(DEMO_PROJECTS); setClients(DEMO_CLIENTS) }
      } else {
        const [{ data: p }, { data: c }, { data: prods }, { data: profs }, { data: settingsRow }] = await Promise.all([
          supabase.from('projects').select('*, client:clients(company,alias), product:products(id,type,name)').order('sort_order', { ascending: true, nullsFirst: false }).order('project_number', { ascending: false }),
          supabase.from('clients').select('id, company, alias').eq('status','active').order('company'),
          supabase.from('products').select('id, type, name').order('order_num', { nullsFirst: false }),
          supabase.from('profiles').select('id, name').order('name'),
          supabase.from('app_config').select('value').eq('key', 'current_cycle').maybeSingle(),
        ])
        if (!isMounted) return
        const projectList = p || []
        setProjects(projectList)
        setClients(c || [])
        setProfiles(profs || [])
        setCurrentCycle(settingsRow?.value || 'A')
        const map = {}
        ;(prods || []).forEach(prod => { if (prod.type) map[prod.type] = prod.name })
        setProductMap(map)
        setProducts(prods || [])
        if (projectList.length > 0) {
          const ids = projectList.map(proj => proj.id)
          const [{ data: taskRows }, { data: itemRows }] = await Promise.all([
            supabase.from('tasks').select('project_id').in('project_id', ids),
            supabase.from('project_items').select('project_id').in('project_id', ids),
          ])
          if (isMounted) {
            if (taskRows) setProjectsWithTasks(new Set(taskRows.map(r => r.project_id)))
            if (itemRows) setProjectsWithItems(new Set(itemRows.map(r => r.project_id)))
          }
        }
      }
      if (isMounted) setLoading(false)
    }
    fetchData()
    return () => { isMounted = false }
  }, [])

  useEffect(() => {
    if (isAdding) addInputRef.current?.focus()
  }, [isAdding])

  async function load() {
    setLoading(true)
    if (isDemo) {
      setProjects(DEMO_PROJECTS)
      setClients(DEMO_CLIENTS)
    } else {
      const [{ data: p }, { data: c }, { data: prods }, { data: profs }] = await Promise.all([
        supabase.from('projects').select('*, client:clients(company,alias), product:products(id,type,name)').order('sort_order', { ascending: true, nullsFirst: false }).order('project_number', { ascending: false }),
        supabase.from('clients').select('id, company, alias').eq('status','active').order('company'),
        supabase.from('products').select('id, type, name').order('order_num', { nullsFirst: false }),
        supabase.from('profiles').select('id, name').order('name'),
      ])
      setProjects(p || [])
      setClients(c || [])
      setProfiles(profs || [])
      const map = {}
      ;(prods || []).forEach(prod => { if (prod.type) map[prod.type] = prod.name })
      setProductMap(map)
      setProducts(prods || [])
    }
    setLoading(false)
  }

  async function stampProject(projectId) {
    setProjects(ps => ps.map(proj => proj.id === projectId ? { ...proj, cycle_tag: currentCycle } : proj))
    await supabase.from('projects').update({ cycle_tag: currentCycle }).eq('id', projectId)
  }

  async function toggleExpand(projectId) {
    const isOpen = expandedRows[projectId]
    setExpandedRows(prev => ({ ...prev, [projectId]: !isOpen }))
    if (!isOpen && !loadedProjects.has(projectId) && !isDemo) {
      const { data } = await supabase
        .from('tasks')
        .select('*, updater:profiles!tasks_updated_by_fkey(name)')
        .eq('project_id', projectId)
        .order('sort_order')
        .order('created_at')
      setProjectTasks(prev => ({ ...prev, [projectId]: data || [] }))
      setLoadedProjects(prev => new Set([...prev, projectId]))
    }
  }

  async function toggleItemExpand(projectId) {
    const isOpen = expandedItemRows[projectId]
    setExpandedItemRows(prev => ({ ...prev, [projectId]: !isOpen }))
    if (!isOpen && !loadedItemProjects.has(projectId) && !isDemo) {
      const { data } = await supabase
        .from('project_items')
        .select('id, item_number, name, scheduled_date, status, sort_order, note, is_hot')
        .eq('project_id', projectId)
        .order('sort_order', { ascending: true, nullsFirst: false })
        .order('item_number')
      setProjectItems(prev => ({ ...prev, [projectId]: data || [] }))
      setLoadedItemProjects(prev => new Set([...prev, projectId]))
    }
  }

  async function addProjectItem(projectId, payload) {
    const existing = projectItems[projectId] || []
    const nextNumber = String(existing.length + 1).padStart(2, '0')
    const { data } = await supabase
      .from('project_items')
      .insert({ ...payload, project_id: projectId, item_number: nextNumber })
      .select('id, item_number, name, scheduled_date, status, sort_order, note, is_hot')
      .single()
    if (data) setProjectItems(prev => ({ ...prev, [projectId]: [...(prev[projectId] || []), data] }))
  }

  async function updateProjectItem(projectId, itemId, updates) {
    const { data } = await supabase
      .from('project_items')
      .update(updates)
      .eq('id', itemId)
      .select('id, item_number, name, scheduled_date, status, sort_order, note, is_hot')
      .single()
    if (data) setProjectItems(prev => ({
      ...prev,
      [projectId]: (prev[projectId] || []).map(i => i.id === itemId ? data : i),
    }))
  }

  async function deleteProjectItem(projectId, itemId) {
    const item = (projectItems[projectId] || []).find(i => i.id === itemId)
    const proofCount = await getItemProofCount(itemId)
    const warning = proofCount > 0
      ? `\n\nThis will also permanently delete ${proofCount} proof${proofCount === 1 ? '' : 's'}, their comments, and any uploaded images.`
      : ''
    if (!window.confirm(`Delete "${item?.name || 'this item'}"?${warning}\n\nThis cannot be undone.`)) return

    const { error, renumbered } = await deleteItemCascade(itemId)
    if (error) { console.error('Delete failed:', error); return }
    setProjectItems(prev => ({ ...prev, [projectId]: renumbered || [] }))
  }

  async function saveProjectTask(projectId, taskId, updates) {
    if (isDemo) return
    const { data } = await supabase
      .from('tasks')
      .update({ ...updates, updated_at: new Date().toISOString() })
      .eq('id', taskId)
      .select('*, updater:profiles!tasks_updated_by_fkey(name)')
      .single()
    if (data) setProjectTasks(prev => ({
      ...prev,
      [projectId]: (prev[projectId] || []).map(t => t.id === taskId ? data : t),
    }))
  }

  async function addProjectTask(projectId, payload) {
    if (isDemo) return
    const tasks = projectTasks[projectId] || []
    const maxOrder = tasks.reduce((m, t) => Math.max(m, t.sort_order || 0), 0)
    const { data } = await supabase
      .from('tasks')
      .insert({ ...payload, project_id: projectId, status: 'Open', sort_order: maxOrder + 1 })
      .select('*, updater:profiles!tasks_updated_by_fkey(name)')
      .single()
    if (data) setProjectTasks(prev => ({
      ...prev,
      [projectId]: [...(prev[projectId] || []), data],
    }))
  }

  async function deleteProjectTask(projectId, taskId) {
    await supabase.from('tasks').delete().eq('id', taskId)
    setProjectTasks(prev => ({
      ...prev,
      [projectId]: (prev[projectId] || []).filter(t => t.id !== taskId),
    }))
  }

  function reorderProjectTasks(projectId, reordered) {
    setProjectTasks(prev => ({ ...prev, [projectId]: reordered }))
    reordered.forEach((t, i) => {
      supabase.from('tasks').update({ sort_order: i }).eq('id', t.id).then(() => {})
    })
  }

  function reorderProjectItems(projectId, reordered) {
    const renumbered = reordered.map((item, i) => ({
      ...item,
      sort_order: i,
      item_number: String(i + 1).padStart(2, '0'),
    }))
    setProjectItems(prev => ({ ...prev, [projectId]: renumbered }))
    renumbered.forEach(item => {
      supabase.from('project_items').update({ sort_order: item.sort_order, item_number: item.item_number }).eq('id', item.id).then(() => {})
    })
  }

  async function toggleProofExpand(itemId) {
    const isOpen = expandedProofRows[itemId]
    setExpandedProofRows(prev => ({ ...prev, [itemId]: !isOpen }))
    if (!isOpen && !loadedProofItems.has(itemId) && !isDemo) {
      const { data } = await supabase
        .from('proofs')
        .select('*')
        .eq('item_id', itemId)
        .order('version', { ascending: true })
      setItemProofs(prev => ({ ...prev, [itemId]: data || [] }))
      setLoadedProofItems(prev => new Set([...prev, itemId]))
    }
  }

  async function addProof(itemId, itemNumber) {
    const proofs = itemProofs[itemId] || []
    const version = proofs.length + 1
    const proof_version = String.fromCharCode(64 + version)
    const { data } = await supabase
      .from('proofs')
      .insert({ item_id: itemId, version, proof_version })
      .select('*')
      .single()
    if (data) setItemProofs(prev => ({ ...prev, [itemId]: [...(prev[itemId] || []), data] }))
  }

  async function deleteProof(itemId, proofId) {
    await supabase.from('proofs').delete().eq('id', proofId)
    setItemProofs(prev => ({
      ...prev,
      [itemId]: (prev[itemId] || []).filter(p => p.id !== proofId),
    }))
  }

  async function updateProof(itemId, proofId, updates) {
    const { error } = await supabase.from('proofs').update(updates).eq('id', proofId)
    if (error) { console.error('updateProof failed:', error.message); return false }
    setItemProofs(prev => ({
      ...prev,
      [itemId]: (prev[itemId] || []).map(p => p.id === proofId ? { ...p, ...updates } : p),
    }))
    return true
  }

  async function handleArchive(project) {
    const newVal = !project.archived
    await supabase.from('projects').update({ archived: newVal }).eq('id', project.id)
    setProjects(ps => ps.map(p => p.id === project.id ? { ...p, archived: newVal } : p))
  }

  async function handleDelete(id) {
    await supabase.from('projects').delete().eq('id', id)
    setProjects(ps => ps.filter(p => p.id !== id))
    setConfirmDelete(null)
  }

  async function saveProject(projectId, updates) {
    if (isDemo) return
    const { data } = await supabase
      .from('projects')
      .update(updates)
      .eq('id', projectId)
      .select('*, client:clients(company,alias), product:products(id,type,name)')
      .single()
    if (data) setProjects(ps => ps.map(p => p.id === projectId ? data : p))
  }

  // Set work_status, financial_status, checked_at, note, is_hot or url inline (List); '' saves as null. Optimistic + rollback, re-entrancy-guarded.
  async function saveProjectStatus(projectId, field, newVal) {
    const key = `${projectId}:${field}`
    if (isDemo || statusInFlightRef.current.has(key)) return
    const project = projects.find(p => p.id === projectId)
    const next = newVal === '' ? null : newVal // keep false (is_hot) as false
    const prev = project?.[field] ?? null
    if (!project || prev === next) return

    statusInFlightRef.current.add(key)
    setProjects(ps => ps.map(p => p.id === projectId ? { ...p, [field]: next } : p))
    const { error } = await supabase.from('projects').update({ [field]: next }).eq('id', projectId)
    if (error) {
      setProjects(ps => ps.map(p => p.id === projectId ? { ...p, [field]: prev } : p))
      console.error(`${field} update failed, reverted:`, error)
    }
    statusInFlightRef.current.delete(key)
  }

  // Stamp (today) or clear Chk on many rows in the current list (filters respected). Asks first;
  // optimistic, and any batch that fails gets its dates put back. Batched to keep request URLs short.
  async function setAllChecks(ids, check) {
    const key = 'all-checks'
    if (isDemo || ids.length === 0 || statusInFlightRef.current.has(key)) return
    const count = `${ids.length} project${ids.length === 1 ? '' : 's'}`
    const message = check
      ? `Check ${count} for today?\n\nOnly projects showing in the list are checked. Older dates are replaced, and this cannot be undone.`
      : `Clear the Chk date on ${count}?\n\nOnly projects showing in the list are cleared. This cannot be undone.`
    if (!window.confirm(message)) return
    const value = check ? new Date().toISOString() : null

    statusInFlightRef.current.add(key)
    const prev = new Map(projects.filter(p => ids.includes(p.id)).map(p => [p.id, p.checked_at]))
    setProjects(ps => ps.map(p => prev.has(p.id) ? { ...p, checked_at: value } : p))
    for (let i = 0; i < ids.length; i += 100) {
      const batch = ids.slice(i, i + 100)
      const { error } = await supabase.from('projects').update({ checked_at: value }).in('id', batch)
      if (error) {
        setProjects(ps => ps.map(p => batch.includes(p.id) ? { ...p, checked_at: prev.get(p.id) } : p))
        console.error('Chk all update failed, reverted:', error)
      }
    }
    statusInFlightRef.current.delete(key)
  }

  // `reordered` holds only the rows on screen (filters, archived and complete may hide others).
  // Rows on screen trade places among the slots they already hold; hidden rows stay where they are.
  // Shared by Client view and List. Saves are queued so quick back-to-back drags can't overlap.
  function handleReorder(reordered) {
    const shown = new Set(reordered.map(p => p.id))
    const queue = [...reordered]
    const next  = projects.map(p => shown.has(p.id) ? queue.shift() : p)
    const changed = next.map((p, i) => ({ id: p.id, sort_order: i, was: p.sort_order })).filter(c => c.was !== c.sort_order)
    setProjects(next.map((p, i) => ({ ...p, sort_order: i })))
    if (isDemo) return
    reorderQueueRef.current = reorderQueueRef.current.then(async () => {
      const results = await Promise.all(changed.map(c =>
        supabase.from('projects').update({ sort_order: c.sort_order }).eq('id', c.id)
      ))
      const failed = results.find(res => res.error)
      if (failed) {
        console.error('Reorder failed, reloading saved order:', failed.error)
        await load()
      }
    }).catch(err => console.error('Reorder failed:', err))
  }

  function startAdd(clientId) {
    setAddingRow({
      client_id:      clientId || clientFilter || (clients[0]?.id || ''),
      name:           '',
      project_number: '',
      product_id:     '',
      product_type:   '',
      category:       'primary',
    })
  }

  async function handleAddSave() {
    const name = addingRow?.name?.trim()
    if (!name) { setAddingRow(null); return }
    if (isDemo) { setAddingRow(null); return }

    const nums = projects.map(p => parseInt(p.project_number, 10)).filter(n => !isNaN(n))
    const nextNumber = addingRow.project_number?.trim()
      || (nums.length ? String(Math.max(...nums) + 1) : '1000')

    const { data } = await supabase
      .from('projects')
      .insert({
        name,
        client_id:      addingRow.client_id || null,
        product_id:     addingRow.product_id || null,
        product_type:   addingRow.product_type || null,
        project_number: nextNumber,
        category:       addingRow.category || 'primary',
        priority:       'Normal',
        proof_status:   'Open',
        inv_status:     'Open',
        collect_status: 'Open',
      })
      .select('*, client:clients(company,alias), product:products(id,type,name)')
      .single()
    if (data) setProjects(prev => [...prev, data])
    setAddingRow(null)
  }

  function handleAddKeyDown(e) {
    if (e.key === 'Enter')  handleAddSave()
    if (e.key === 'Escape') setAddingRow(null)
  }

  async function handleListAdd() {
    if (isDemo) return
    const nums = projects.map(p => parseInt(p.project_number, 10)).filter(n => !isNaN(n))
    const nextNumber = nums.length ? String(Math.max(...nums) + 1) : '1000'
    const { data } = await supabase
      .from('projects')
      .insert({
        name:           'New Project',
        project_number: nextNumber,
        // take on the active hot, category and status filters so the new row doesn't vanish
        is_hot:           hotFilter,
        work_status:      workFilter || 'Open',
        financial_status: financialFilter || 'Open',
        category:       categoryFilter || 'primary',
        priority:       'Normal',
        proof_status:   'Open',
        inv_status:     'Open',
        collect_status: 'Open',
      })
      .select('*, client:clients(company,alias), product:products(id,type,name)')
      .single()
    if (data) setProjects(prev => [...prev, data])
  }

  const matching = projects.filter(p => {
    if (!showArchived && p.archived) return false
    if (showArchived  && !p.archived) return false
    if (clientFilter && p.client_id !== clientFilter) return false
    if (viewMode === 'list' && categoryFilter && p.category !== categoryFilter) return false
    if (viewMode === 'list' && hotFilter && !p.is_hot) return false
    if (viewMode === 'list' && !matchesStatus(p.work_status, workFilter)) return false
    if (viewMode === 'list' && !matchesStatus(p.financial_status, financialFilter)) return false
    const q = search.toLowerCase()
    return !q
      || p.name.toLowerCase().includes(q)
      || (p.project_number || '').includes(q)
      || (p.client?.company || '').toLowerCase().includes(q)
  })

  // List hides complete projects by default. Filtering for Complete shows them without needing Show all.
  const filteringComplete = workFilter === 'Complete' || financialFilter === 'Complete'
  const hideComplete  = viewMode === 'list' && !showComplete && !filteringComplete
  const filtered      = hideComplete ? matching.filter(p => !isProjectComplete(p)) : matching
  const completeCount = matching.filter(isProjectComplete).length
  const anyFilterActive = !!(clientFilter || categoryFilter || hotFilter || workFilter || financialFilter || search)

  // List circles: first click narrows to that row's value, second click releases it. Each one drives
  // its topbar dropdown and leaves the other filters alone, so they stack and come off one at a time.
  function toggleQuickFilter(kind, value) {
    const setFilter = { client: setClientFilter, work: setWorkFilter, financial: setFinancialFilter }[kind]
    setFilter(cur => cur === value ? '' : value)
  }

  function clearFilters() {
    setClientFilter('')
    setCategoryFilter('')
    setHotFilter(false)
    setWorkFilter('')
    setFinancialFilter('')
    setSearch('')
  }

  const totalEst  = filtered.reduce((s, p) => s + (p.est_amount  || 0), 0)
  const totalOwed = filtered.reduce((s, p) => s + (p.client_owed || 0), 0)
  const totalPaid = filtered.reduce((s, p) => s + (p.client_paid || 0), 0)


  return (
    <div className="fade-in">
      <div className="topbar">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <span className="breadcrumb-current" style={{ fontSize: 20, fontWeight: 700 }}>Projects</span>
          <div style={{ display: 'flex', border: '1px solid var(--border2)', borderRadius: 6, overflow: 'hidden' }}>
            <button
              onClick={() => setViewMode('client')}
              style={{ padding: '4px 12px', fontSize: 12, fontWeight: 600, border: 'none', borderRight: '1px solid var(--border2)', cursor: 'pointer', background: viewMode === 'client' ? 'var(--bg3)' : 'transparent', color: viewMode === 'client' ? 'var(--text)' : 'var(--text3)' }}
            >Client</button>
            <button
              onClick={() => setViewMode('list')}
              style={{ padding: '4px 12px', fontSize: 12, fontWeight: 600, border: 'none', cursor: 'pointer', background: viewMode === 'list' ? 'var(--bg3)' : 'transparent', color: viewMode === 'list' ? 'var(--text)' : 'var(--text3)' }}
            >List</button>
          </div>
        </div>
        <select
          value={clientFilter}
          onChange={e => setClientFilter(e.target.value)}
          style={{ width: 180 }}
        >
          <option value="">All clients</option>
          {clients.map(c => (
            <option key={c.id} value={c.id}>{c.company}</option>
          ))}
        </select>
        {viewMode === 'list' && (
          <>
            <select
              value={categoryFilter}
              onChange={e => setCategoryFilter(e.target.value)}
              title="Filter by category"
              style={{ width: 150, borderColor: categoryFilter ? 'var(--accent)' : undefined }}
            >
              <option value="">All categories</option>
              {CATEGORY_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
            <select
              value={workFilter}
              onChange={e => setWorkFilter(e.target.value)}
              title="Filter by work status"
              style={{ width: 150, borderColor: workFilter ? 'var(--accent)' : undefined }}
            >
              <option value="">All work</option>
              {PROJECT_WORK_STATUSES.map(s => <option key={s} value={s}>{s}</option>)}
            </select>
            <select
              value={financialFilter}
              onChange={e => setFinancialFilter(e.target.value)}
              title="Filter by financial status"
              style={{ width: 160, borderColor: financialFilter ? 'var(--accent)' : undefined }}
            >
              <option value="">All financial</option>
              {PROJECT_FINANCIAL_STATUSES.map(s => <option key={s} value={s}>{s}</option>)}
            </select>
          </>
        )}
        <input
          type="text"
          placeholder="Search projects…"
          value={search}
          onChange={e => setSearch(e.target.value)}
          style={{ width: 200, minWidth: 90 }}
        />
        {viewMode === 'list' && (
          <>
            <button
              className="btn btn-ghost btn-sm"
              onClick={() => setHotFilter(v => !v)}
              aria-pressed={hotFilter}
              title={hotFilter ? 'Showing hot projects only — click for all' : 'Show hot projects only'}
              style={{
                flexShrink: 0,
                background:  hotFilter ? '#e05252' : undefined,
                color:       hotFilter ? '#fff' : undefined,
                borderColor: hotFilter ? '#e05252' : undefined,
              }}
            >Hot</button>
            <button
              className="btn btn-ghost btn-sm"
              onClick={clearFilters}
              disabled={!anyFilterActive}
              title="Clear client, category, work, financial, search and hot filters"
              style={{ flexShrink: 0, whiteSpace: 'nowrap', opacity: anyFilterActive ? 1 : 0.4 }}
            >Clear</button>
            <button
              className="btn btn-ghost btn-sm"
              onClick={() => setShowComplete(v => !v)}
              disabled={filteringComplete}
              title={showComplete ? 'Hide complete projects' : 'Show complete projects too'}
              style={{ flexShrink: 0, whiteSpace: 'nowrap', opacity: filteringComplete ? 0.4 : 1 }}
            >{showComplete ? 'Hide complete' : `Show all${hideComplete && completeCount ? ` (+${completeCount})` : ''}`}</button>
          </>
        )}
      </div>

      <div className="page-content">
        {tab !== 'work' ? (
          <FinancialView
            projects={filtered}
            loading={loading}
            totalEst={totalEst}
            totalOwed={totalOwed}
            totalPaid={totalPaid}
            onView={id => navigate(`/projects/${id}`)}
          />
        ) : viewMode === 'list' ? (
          <ListView
            projects={filtered}
            clients={clients}
            products={products}
            confirmDelete={confirmDelete}
            onSaveProject={saveProject}
            onSaveStatus={saveProjectStatus}
            onSaveUrl={(id, url) => saveProjectStatus(id, 'url', url)}
            onArchive={handleArchive}
            onDeleteRequest={id => setConfirmDelete(id)}
            onDeleteCancel={() => setConfirmDelete(null)}
            onDeleteConfirm={handleDelete}
            onEdit={p => setEditProject(p)}
            onAdd={handleListAdd}
            quickFilter={{ client: clientFilter, work: workFilter, financial: financialFilter }}
            onQuickFilter={toggleQuickFilter}
            onReorder={handleReorder}
            onCheckAll={ids => setAllChecks(ids, true)}
            onClearChecks={ids => setAllChecks(ids, false)}
          />
        ) : (
          <WorkView
            projects={filtered}
            clients={clients}
            productMap={productMap}
            products={products}
            profiles={profiles}
            loading={loading}
            showArchived={showArchived}
            confirmDelete={confirmDelete}
            addingRow={addingRow}
            setAddingRow={setAddingRow}
            addInputRef={addInputRef}
            clientFilter={clientFilter}
            expandedRows={expandedRows}
            expandedItemRows={expandedItemRows}
            projectTasks={projectTasks}
            projectsWithTasks={projectsWithTasks}
            projectItems={projectItems}
            projectsWithItems={projectsWithItems}
            onToggleExpand={toggleExpand}
            onToggleItemExpand={toggleItemExpand}
            onAddItem={addProjectItem}
            onUpdateItem={updateProjectItem}
            onDeleteItem={deleteProjectItem}
            onReorderItems={reorderProjectItems}
            expandedProofRows={expandedProofRows}
            itemProofs={itemProofs}
            onToggleProofExpand={toggleProofExpand}
            onAddProof={addProof}
            onDeleteProof={deleteProof}
            onUpdateProof={updateProof}
            onSaveTask={saveProjectTask}
            onAddTask={addProjectTask}
            onDeleteTask={deleteProjectTask}
            onReorderTasks={reorderProjectTasks}
            onEdit={p => setEditProject(p)}
            onArchive={handleArchive}
            onDeleteRequest={id => setConfirmDelete(id)}
            onDeleteCancel={() => setConfirmDelete(null)}
            onDeleteConfirm={handleDelete}
            onView={id => navigate(`/projects/${id}`)}
            onReorder={handleReorder}
            onStartAdd={startAdd}
            onAddSave={handleAddSave}
            onAddKeyDown={handleAddKeyDown}
            onSaveProject={saveProject}
            currentCycle={currentCycle}
            onStampProject={stampProject}
          />
        )}
      </div>

      {editProject && (
        <ProjectModal
          project={editProject}
          clients={clients}
          projects={projects}
          products={products}
          onClose={() => setEditProject(null)}
          onSaved={() => { setEditProject(null); load() }}
        />
      )}
    </div>
  )
}

// ── PROJECT ROW ──────────────────────────────────────────────────────────
function ProjectRow({
  p, showArchived, confirmDelete, products,
  isExpanded, expandedItemRows,
  tasks, hasTasks, hasItems, profiles, projectItems, expandedProofRows, itemProofs,
  isDragging, isDragTarget,
  onDragStart, onDragOver, onDrop, onDragEnd,
  onToggleExpand, onToggleItemExpand,
  onEdit, onArchive, onDeleteRequest, onDeleteCancel, onDeleteConfirm,
  onStartAdd, onSaveProject,
  onSaveTask, onAddTask, onDeleteTask, onReorderTasks,
  onAddItem, onUpdateItem, onDeleteItem, onReorderItems,
  onToggleProofExpand, onAddProof, onDeleteProof, onUpdateProof,
  currentCycle, onStampProject,
}) {
  const [editField, setEditField] = useState(null)
  const [editVal,   setEditVal]   = useState('')
  const editValRef = useRef('')

  function startEdit(field, val) { setEditField(field); setEditVal(val || ''); editValRef.current = val || '' }

  function commit() {
    const original = editField === 'name' ? p.name : p.project_number
    setEditField(null)
    const trimmed = editValRef.current.trim()
    const saveVal = editField === 'project_number' ? (trimmed || null) : trimmed
    if (trimmed !== (original || '').trim()) onSaveProject(p.id, { [editField]: saveVal })
  }

  if (confirmDelete === p.id) {
    return (
      <Fragment>
        <tr style={{ background: 'var(--red-bg)' }}>
          <td></td><td></td>
          <td colSpan={4} style={{ padding: '10px 16px', color: 'var(--text2)', fontSize: 13 }}>
            Delete <strong>{p.name}</strong>? This cannot be undone.
          </td>
          <td style={{ whiteSpace: 'nowrap' }}>
            <button className="btn btn-sm" style={{ background: 'var(--red)', color: '#fff', marginRight: 6 }} onClick={() => onDeleteConfirm(p.id)}>Delete</button>
            <button className="btn btn-ghost btn-sm" onClick={onDeleteCancel}>Cancel</button>
          </td>
        </tr>
      </Fragment>
    )
  }

  return (
    <Fragment>
      <tr
        draggable
        onDragStart={onDragStart}
        onDragOver={onDragOver}
        onDrop={onDrop}
        onDragEnd={onDragEnd}
        style={{
          background: '#ffffff',
          opacity: isDragging ? 0.4 : (p.archived ? 0.55 : 1),
          outline: isDragTarget ? '2px solid var(--accent)' : undefined,
          cursor: 'default',
        }}
      >
        <td style={{ cursor: 'grab', color: 'var(--text3)', fontSize: 15, userSelect: 'none', padding: '12px 4px 12px 4px', width: 25, borderRight: '1px solid var(--border)' }}>⠿</td>

        <td onClick={e => e.stopPropagation()} style={{ borderRight: '1px solid var(--border)', width: 65, padding: '8px 8px 8px 12px', whiteSpace: 'nowrap' }}>
          <button className="btn btn-ghost btn-icon" onClick={() => onToggleExpand(p.id)} title="Toggle Tasks" style={{ padding: 0, border: 'none', background: 'none', marginRight: 4, opacity: isExpanded ? 1 : 0.45, transition: 'opacity 0.15s' }}>
            <img src={hasTasks ? iconTodo : iconTodoEmpty} width={25} height={25} alt="Tasks" style={{ display: 'block' }} />
          </button>
          <button className="btn btn-ghost btn-icon" onClick={() => onToggleItemExpand(p.id)} title="Toggle Items" style={{ padding: 0, border: 'none', background: 'none', opacity: expandedItemRows[p.id] ? 1 : 0.45, transition: 'opacity 0.15s' }}>
            <img src={hasItems ? iconItem : iconItemEmpty} width={25} height={25} alt="Items" style={{ display: 'block' }} />
          </button>
        </td>

        {/* project name — inline editable */}
        <td className="td-main" style={{ borderRight: '1px solid var(--border)', width: 200, padding: '8px 12px' }}>
          {editField === 'name' ? (
            <input autoFocus value={editVal} onChange={e => { setEditVal(e.target.value); editValRef.current = e.target.value }} onBlur={commit}
              onKeyDown={e => { if (e.key === 'Enter') e.target.blur(); if (e.key === 'Escape') setEditField(null) }}
              style={{ width: '100%', background: 'var(--bg3)', border: '1px solid var(--accent)', borderRadius: 6, padding: '3px 7px', color: 'var(--text)', fontSize: 13 }} />
          ) : (
            <span style={{ cursor: 'text', display: 'flex', alignItems: 'center', gap: 7 }} onClick={() => startEdit('name', p.name)}>
              <span style={{ width: 9, height: 9, borderRadius: '50%', background: CATEGORY_COLORS[p.category] || CATEGORY_COLORS.primary, flexShrink: 0, display: 'inline-block' }} />
              {p.name}
            </span>
          )}
        </td>

        {/* project number — inline editable */}
        <td style={{ borderRight: '1px solid var(--border)', width: 75, color: 'var(--text2)', fontSize: 12, padding: '8px 12px', textAlign: 'center' }}>
          {editField === 'project_number' ? (
            <input autoFocus value={editVal} onChange={e => { setEditVal(e.target.value); editValRef.current = e.target.value }} onBlur={commit}
              onKeyDown={e => { if (e.key === 'Enter') e.target.blur(); if (e.key === 'Escape') setEditField(null) }}
              style={{ width: '100%', background: 'var(--bg3)', border: '1px solid var(--accent)', borderRadius: 6, padding: '3px 7px', color: 'var(--text2)', fontSize: 12, textAlign: 'center' }} />
          ) : (
            <span style={{ cursor: 'text', display: 'block' }} onClick={() => startEdit('project_number', p.project_number)}>
              {p.project_number || <span style={{ color: 'var(--text3)', fontStyle: 'italic' }}>—</span>}
            </span>
          )}
        </td>

        {/* tags / product — inline dropdown */}
        <td style={{ borderRight: '1px solid var(--border)', color: 'var(--text2)', fontSize: 13, whiteSpace: 'nowrap', padding: '4px 12px' }}>
          {editField === 'product' ? (
            <select
              autoFocus
              defaultValue={p.product_id || ''}
              onChange={e => {
                const selected = products.find(pr => pr.id === e.target.value)
                onSaveProject(p.id, { product_id: e.target.value || null, product_type: selected?.type || null })
                setEditField(null)
              }}
              onBlur={() => setEditField(null)}
              style={{ background: 'var(--bg3)', border: '1px solid var(--accent)', borderRadius: 6, padding: '3px 7px', color: 'var(--text)', fontSize: 13 }}
            >
              <option value="">— None —</option>
              {products.map(pr => (
                <option key={pr.id} value={pr.id}>
                  {pr.type}{pr.name ? ` | ${pr.name}` : ''}
                </option>
              ))}
            </select>
          ) : (
            <span style={{ cursor: 'pointer', display: 'block' }} onClick={() => setEditField('product')}>
              {p.product ? `${p.product.type}${p.product.name ? ` | ${p.product.name}` : ''}` : p.product_type || '—'}
            </span>
          )}
        </td>

        {/* category — inline dropdown */}
        <td style={{ borderRight: '1px solid var(--border)', color: 'var(--text2)', fontSize: 13, whiteSpace: 'nowrap', padding: '4px 12px' }}>
          {editField === 'category' ? (
            <select
              autoFocus
              defaultValue={p.category || 'primary'}
              onChange={e => {
                onSaveProject(p.id, { category: e.target.value })
                setEditField(null)
              }}
              onBlur={() => setEditField(null)}
              style={{ background: 'var(--bg3)', border: '1px solid var(--accent)', borderRadius: 6, padding: '3px 7px', color: 'var(--text)', fontSize: 13 }}
            >
              {CATEGORY_OPTIONS.map(opt => (
                <option key={opt.value} value={opt.value}>{opt.label}</option>
              ))}
            </select>
          ) : (
            <span
              style={{ cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 6 }}
              onClick={() => setEditField('category')}
            >
              <span style={{ width: 9, height: 9, borderRadius: '50%', background: CATEGORY_COLORS[p.category] || CATEGORY_COLORS.primary, flexShrink: 0, display: 'inline-block' }} />
              {CATEGORY_OPTIONS.find(o => o.value === (p.category || 'primary'))?.label || 'Primary'}
            </span>
          )}
        </td>

        <td onClick={e => e.stopPropagation()} style={{ width: 225, whiteSpace: 'nowrap', padding: '8px 10px' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 4 }}>
            {!showArchived && (
              <button className="btn btn-ghost btn-sm" style={{ border: '1px solid #333' }} title="Edit project" onClick={() => onEdit(p)}>✏️</button>
            )}
            <button className="btn btn-ghost btn-sm" style={{ border: '1px solid #333' }} title={p.archived ? 'Restore' : 'Archive'} onClick={() => onArchive(p)}>
              {p.archived ? <RestoreIcon /> : <ArchiveIcon />}
            </button>
            <button className="btn btn-ghost btn-sm" style={{ color: 'var(--red)', border: '1px solid #333' }} title="Delete project" onClick={() => onDeleteRequest(p.id)}>🗑️</button>
            <button className="btn btn-ghost btn-sm" style={{ border: '1px solid #333' }} title="Add new project" onClick={() => onStartAdd(p.client_id)}>+</button>
          </div>
        </td>
      </tr>

      {isExpanded && (
        <tr className="drawer-row">
          <td colSpan={7} style={{ padding: 0 }}>
            <TaskDrawer projectId={p.id} tasks={tasks} profiles={profiles} onSaveTask={onSaveTask} onAddTask={onAddTask} onDeleteTask={onDeleteTask} onReorder={onReorderTasks} currentCycle={currentCycle} projectCycleTag={p.cycle_tag} onStampProject={onStampProject} />
          </td>
        </tr>
      )}

      {expandedItemRows[p.id] && (
        <tr>
          <td colSpan={7} style={{ padding: 0 }}>
            <ItemDrawer projectId={p.id} items={projectItems[p.id] || []} onAddItem={onAddItem} onUpdateItem={onUpdateItem} onDeleteItem={onDeleteItem} onReorder={onReorderItems}
              expandedProofRows={expandedProofRows} itemProofs={itemProofs} onToggleProofExpand={onToggleProofExpand} onAddProof={onAddProof} onDeleteProof={onDeleteProof} onUpdateProof={onUpdateProof} />
          </td>
        </tr>
      )}
    </Fragment>
  )
}

// ── GROUP helpers ───────────────────────────────────────────────────────
function groupByClient(projects) {
  const map = {}
  for (const p of projects) {
    const key  = p.client_id || '__none__'
    const name = p.client?.company || p.client?.alias || 'No client'
    if (!map[key]) map[key] = { clientId: key, name, projects: [] }
    map[key].projects.push(p)
  }
  return Object.values(map).sort((a, b) => a.name.localeCompare(b.name))
}

// ── WORK VIEW ───────────────────────────────────────────────────────────
function WorkView({
  projects, clients, productMap, products, profiles, loading, showArchived, confirmDelete,
  addingRow, setAddingRow, addInputRef, clientFilter,
  expandedRows, expandedItemRows, projectTasks, projectsWithTasks, projectItems, projectsWithItems, onToggleExpand, onToggleItemExpand, onSaveTask, onAddTask, onDeleteTask, onReorderTasks, onAddItem, onUpdateItem, onDeleteItem, onReorderItems,
  expandedProofRows, itemProofs, onToggleProofExpand, onAddProof, onDeleteProof, onUpdateProof,
  onEdit, onArchive, onDeleteRequest, onDeleteCancel, onDeleteConfirm,
  onView, onReorder, onStartAdd, onAddSave, onAddKeyDown, onSaveProject,
  currentCycle, onStampProject,
}) {
  const [dragIdx, setDragIdx]               = useState(null)
  const [dragOverIdx, setDragOverIdx]       = useState(null)
  const [expandedClientId, setExpandedClientId] = useState(() => localStorage.getItem('cf_open_clients') || null)

  useEffect(() => {
    if (expandedClientId === null) localStorage.removeItem('cf_open_clients')
    else localStorage.setItem('cf_open_clients', expandedClientId)
  }, [expandedClientId])

  function toggleClient(clientId) {
    setExpandedClientId(prev => prev === clientId ? null : clientId)
  }

  function handleDragStart(e, idx) {
    e.dataTransfer.effectAllowed = 'move'
    setDragIdx(idx)
  }

  function handleDragOver(e, idx) {
    e.preventDefault()
    setDragOverIdx(idx)
  }

  function handleDrop(toIdx) {
    if (dragIdx === null || dragIdx === toIdx) { reset(); return }
    const reordered = [...projects]
    const [moved] = reordered.splice(dragIdx, 1)
    reordered.splice(toIdx, 0, moved)
    onReorder(reordered)
    reset()
  }

  function reset() { setDragIdx(null); setDragOverIdx(null) }


  if (loading) return <div className="card"><div className="empty-state text-dim">Loading…</div></div>

  if (projects.length === 0) {
    const emptyClientName = clientFilter
      ? (clients.find(c => c.id === clientFilter)?.company || 'this client')
      : null

    return (
      <div className="card">
        {addingRow === null ? (
          <>
            <EmptyState
              icon="📁"
              title={showArchived ? 'No archived projects' : emptyClientName ? `No projects yet for ${emptyClientName}` : 'No projects found'}
              sub={showArchived ? '' : 'Add a project to get started'}
            />
            {!showArchived && (
              <div style={{ textAlign: 'center', paddingBottom: 24 }}>
                <button className="btn btn-ghost btn-sm" onClick={() => onStartAdd(clientFilter || '')}>+ Add project</button>
              </div>
            )}
          </>
        ) : (
          <div className="table-wrap">
            <table>
              <tbody>
                <tr style={{ background: 'var(--accent-glow)' }}>
                  <td style={{ width: 25 }} />
                  <td style={{ width: 65 }} />
                  <td style={{ padding: '7px 12px' }}>
                    <input
                      ref={addInputRef}
                      value={addingRow.name}
                      onChange={e => setAddingRow(r => ({ ...r, name: e.target.value }))}
                      placeholder="Project name…"
                      onKeyDown={onAddKeyDown}
                      style={{ width: '100%', background: 'var(--bg3)', border: '1px solid var(--border)', borderRadius: 6, padding: '3px 7px', color: 'var(--text)', fontSize: 13 }}
                    />
                  </td>
                  <td style={{ padding: '7px 8px' }}>
                    <input
                      value={addingRow.project_number}
                      onChange={e => setAddingRow(r => ({ ...r, project_number: e.target.value }))}
                      placeholder="Auto"
                      onKeyDown={onAddKeyDown}
                      style={{ width: '100%', background: 'var(--bg3)', border: '1px solid var(--border)', borderRadius: 6, padding: '3px 7px', color: 'var(--text)', fontSize: 13, textAlign: 'center' }}
                    />
                  </td>
                  <td style={{ padding: '7px 8px' }}>
                    <select
                      value={addingRow.product_id}
                      onChange={e => {
                        const sel = products.find(pr => pr.id === e.target.value)
                        setAddingRow(r => ({ ...r, product_id: e.target.value, product_type: sel?.type || '' }))
                      }}
                      style={{ width: '100%', background: 'var(--bg3)', border: '1px solid var(--border)', borderRadius: 6, padding: '3px 7px', color: 'var(--text)', fontSize: 13 }}
                    >
                      <option value="">— Product —</option>
                      {products.map(pr => (
                        <option key={pr.id} value={pr.id}>{pr.type}{pr.name ? ` | ${pr.name}` : ''}</option>
                      ))}
                    </select>
                  </td>
                  <td style={{ padding: '7px 8px' }}>
                    <select
                      value={addingRow.category}
                      onChange={e => setAddingRow(r => ({ ...r, category: e.target.value }))}
                      style={{ width: '100%', background: 'var(--bg3)', border: '1px solid var(--border)', borderRadius: 6, padding: '3px 7px', color: 'var(--text)', fontSize: 13 }}
                    >
                      {CATEGORY_OPTIONS.map(opt => (
                        <option key={opt.value} value={opt.value}>{opt.label}</option>
                      ))}
                    </select>
                  </td>
                  <td style={{ padding: '7px 10px', whiteSpace: 'nowrap' }}>
                    <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 4 }}>
                      <button className="btn btn-primary btn-sm" onClick={onAddSave}>Save</button>
                      <button className="btn btn-ghost btn-sm" onClick={() => setAddingRow(null)}>Cancel</button>
                    </div>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        )}
      </div>
    )
  }

  const groups = groupByClient(projects)
  const visibleGroups = expandedClientId
    ? groups.filter(g => g.clientId === expandedClientId)
    : groups

  return (
    <div className="card" style={{ background: 'transparent', border: 'none' }}>
      <div className="table-wrap">
        <table>
          {visibleGroups.map((group, groupIdx) => (
              <tbody key={`group-${group.name}`}>
                {/* Gap between client bars */}
                {groupIdx > 0 && (
                  <tr aria-hidden="true"><td colSpan={7} style={{ padding: 0, height: 8, background: 'transparent', border: 'none' }} /></tr>
                )}
                {/* Client group header */}
                <tr
                  style={{ cursor: 'pointer' }}
                  onClick={() => toggleClient(group.clientId)}
                >
                  <td colSpan={7} style={{ padding: 0, border: 'none' }}>
                    <div style={{
                      background: expandedClientId === group.clientId ? '#1a1a1a' : '#ffffff',
                      borderRadius: 8,
                      padding: '7px 16px',
                      fontSize: 13,
                      fontWeight: 600,
                      color: expandedClientId === group.clientId ? '#ffffff' : '#1a1a1a',
                      userSelect: 'none',
                    }}>
                      {group.name}
                    </div>
                  </td>
                </tr>

                {/* Project rows — only visible when this client is expanded */}
                {expandedClientId === group.clientId && group.projects.map((p) => {
                  const globalIdx = projects.indexOf(p)
                  return (
                    <ProjectRow
                      key={p.id}
                      p={p}
                      showArchived={showArchived}
                      confirmDelete={confirmDelete}
                      isExpanded={expandedRows[p.id]}
                      expandedItemRows={expandedItemRows}
                      tasks={projectTasks[p.id] || []}
                      hasTasks={projectTasks[p.id] ? (projectTasks[p.id].length > 0) : projectsWithTasks.has(p.id)}
                      hasItems={projectItems[p.id] ? (projectItems[p.id].length > 0) : projectsWithItems.has(p.id)}
                      profiles={profiles}
                      projectItems={projectItems}
                      expandedProofRows={expandedProofRows}
                      itemProofs={itemProofs}
                      isDragging={dragIdx === globalIdx}
                      isDragTarget={dragOverIdx === globalIdx && dragIdx !== null && dragIdx !== globalIdx}
                      onDragStart={e => handleDragStart(e, globalIdx)}
                      onDragOver={e => handleDragOver(e, globalIdx)}
                      onDrop={() => handleDrop(globalIdx)}
                      onDragEnd={reset}
                      onToggleExpand={onToggleExpand}
                      onToggleItemExpand={onToggleItemExpand}
                      onEdit={onEdit}
                      onArchive={onArchive}
                      onDeleteRequest={onDeleteRequest}
                      onDeleteCancel={onDeleteCancel}
                      onDeleteConfirm={onDeleteConfirm}
                      onStartAdd={onStartAdd}
                      onSaveProject={onSaveProject}
                      products={products}
                      onSaveTask={onSaveTask}
                      onAddTask={onAddTask}
                      onDeleteTask={onDeleteTask}
                      onReorderTasks={onReorderTasks}
                      onAddItem={onAddItem}
                      onUpdateItem={onUpdateItem}
                      onDeleteItem={onDeleteItem}
                      onReorderItems={onReorderItems}
                      onToggleProofExpand={onToggleProofExpand}
                      onAddProof={onAddProof}
                      onDeleteProof={onDeleteProof}
                      onUpdateProof={onUpdateProof}
                      currentCycle={currentCycle}
                      onStampProject={onStampProject}
                    />
                  )
                })}

                {/* Add project button — only visible when this client is expanded and not already adding */}
                {expandedClientId === group.clientId && addingRow === null && (
                  <tr>
                    <td colSpan={7} style={{ padding: '8px 16px', border: 'none' }}>
                      <button className="btn btn-ghost btn-sm" onClick={() => onStartAdd(group.clientId)}>+ Add project</button>
                    </td>
                  </tr>
                )}

                {/* Inline add row — appears at bottom of matching client group */}
                {expandedClientId === group.clientId && addingRow !== null && addingRow.client_id === group.clientId && (
                  <tr style={{ background: 'var(--accent-glow)' }}>
                    <td style={{ width: 25 }} />
                    <td style={{ width: 65 }} />
                    <td style={{ padding: '7px 12px' }}>
                      <input
                        ref={addInputRef}
                        value={addingRow.name}
                        onChange={e => setAddingRow(r => ({ ...r, name: e.target.value }))}
                        placeholder="Project name…"
                        onKeyDown={onAddKeyDown}
                        style={{ width: '100%', background: 'var(--bg3)', border: '1px solid var(--border)', borderRadius: 6, padding: '3px 7px', color: 'var(--text)', fontSize: 13 }}
                      />
                    </td>
                    <td style={{ padding: '7px 8px' }}>
                      <input
                        value={addingRow.project_number}
                        onChange={e => setAddingRow(r => ({ ...r, project_number: e.target.value }))}
                        placeholder="Auto"
                        onKeyDown={onAddKeyDown}
                        style={{ width: '100%', background: 'var(--bg3)', border: '1px solid var(--border)', borderRadius: 6, padding: '3px 7px', color: 'var(--text)', fontSize: 13, textAlign: 'center' }}
                      />
                    </td>
                    <td style={{ padding: '7px 8px' }}>
                      <select
                        value={addingRow.product_id}
                        onChange={e => {
                          const sel = products.find(pr => pr.id === e.target.value)
                          setAddingRow(r => ({ ...r, product_id: e.target.value, product_type: sel?.type || '' }))
                        }}
                        style={{ width: '100%', background: 'var(--bg3)', border: '1px solid var(--border)', borderRadius: 6, padding: '3px 7px', color: 'var(--text)', fontSize: 13 }}
                      >
                        <option value="">— Product —</option>
                        {products.map(pr => (
                          <option key={pr.id} value={pr.id}>{pr.type}{pr.name ? ` | ${pr.name}` : ''}</option>
                        ))}
                      </select>
                    </td>
                    <td style={{ padding: '7px 8px' }}>
                      <select
                        value={addingRow.category}
                        onChange={e => setAddingRow(r => ({ ...r, category: e.target.value }))}
                        style={{ width: '100%', background: 'var(--bg3)', border: '1px solid var(--border)', borderRadius: 6, padding: '3px 7px', color: 'var(--text)', fontSize: 13 }}
                      >
                        {CATEGORY_OPTIONS.map(opt => (
                          <option key={opt.value} value={opt.value}>{opt.label}</option>
                        ))}
                      </select>
                    </td>
                    <td style={{ padding: '7px 10px', whiteSpace: 'nowrap' }}>
                      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 4 }}>
                        <button className="btn btn-primary btn-sm" onClick={onAddSave}>Save</button>
                        <button className="btn btn-ghost btn-sm" onClick={() => setAddingRow(null)}>Cancel</button>
                      </div>
                    </td>
                  </tr>
                )}
              </tbody>
            ))}

          <tbody>

            {/* Empty state + add button when no groups */}
            {groups.length === 0 && addingRow === null && (
              <tr>
                <td colSpan={7} style={{ padding: '2.5rem', textAlign: 'center', color: 'var(--text3)' }}>
                  No projects found.{' '}
                  <button className="btn btn-ghost btn-sm" onClick={onStartAdd}>+ Add first project</button>
                </td>
              </tr>
            )}
          </tbody>
        </table>

      </div>
    </div>
  )
}

// ── FINANCIAL VIEW ──────────────────────────────────────────────────────
function FinancialView({ projects, loading, totalEst, totalOwed, totalPaid, onView }) {
  if (loading) return <div className="card"><div className="empty-state text-dim">Loading…</div></div>
  return (
    <div className="card">
      <div className="card-header"><span className="card-title">Financial overview</span></div>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>#</th><th>Project</th><th>Client</th><th>Est amount</th>
              <th>C owed</th><th>C paid</th><th>Balance</th>
              <th>Team owed</th><th>Team paid</th><th>Invoice</th><th></th>
            </tr>
          </thead>
          <tbody>
            {projects.map(p => {
              const balance = (p.client_owed || 0) - (p.client_paid || 0)
              return (
                <tr key={p.id}>
                  <td className="text-mono text-dim">{p.project_number}</td>
                  <td className="td-main">{p.name}</td>
                  <td>{p.client?.company || '—'}</td>
                  <td className="text-mono">{fmt$(p.est_amount)}</td>
                  <td className="text-mono text-amber">{fmt$(p.client_owed)}</td>
                  <td className="text-mono text-green">{fmt$(p.client_paid)}</td>
                  <td className="text-mono" style={{ color: balance > 0 ? 'var(--red)' : 'var(--green)' }}>
                    {fmt$(balance)}
                  </td>
                  <td className="text-mono text-dim">{fmt$(p.team_owed)}</td>
                  <td className="text-mono text-dim">{fmt$(p.team_paid)}</td>
                  <td><StatusBadge status={p.inv_status} /></td>
                  <td>
                    <button className="btn btn-ghost btn-sm" onClick={() => onView(p.id)}>View</button>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
        <div style={{
          padding: '14px 20px',
          borderTop: '2px solid var(--border2)',
          display: 'flex', justifyContent: 'flex-end', gap: 40,
          fontFamily: 'DM Mono, monospace', fontSize: 13,
        }}>
          <span className="text-dim">Total est: <span style={{ color: 'var(--text)', fontWeight: 600 }}>{fmt$(totalEst)}</span></span>
          <span className="text-dim">Total owed: <span style={{ color: 'var(--amber)', fontWeight: 600 }}>{fmt$(totalOwed)}</span></span>
          <span className="text-dim">Total paid: <span style={{ color: 'var(--green)', fontWeight: 600 }}>{fmt$(totalPaid)}</span></span>
        </div>
      </div>
    </div>
  )
}

// ── PROJECT MODAL (edit only) ────────────────────────────────────────────
function ProjectModal({ project, clients, projects, products, onClose, onSaved }) {
  const [form, setForm] = useState({
    project_number: project?.project_number ?? '',
    name:           project?.name           || '',
    client_id:      project?.client_id      || (clients[0]?.id || ''),
    product_id:     project?.product_id      || '',
    product_type:   project?.product_type   || '',
    category:       project?.category       || 'primary',
    priority:       project?.priority       || 'Normal',
    area:           project?.area           || '',
    est_status:     project?.est_status     || 'Open',
    proof_status:   project?.proof_status   || 'Open',
    inv_status:     project?.inv_status     || 'Open',
    collect_status: project?.collect_status || 'Open',
    est_amount:     project?.est_amount     || '',
    client_owed:    project?.client_owed    || '',
    client_paid:    project?.client_paid    || '',
    team_owed:      project?.team_owed      || '',
    team_paid:      project?.team_paid      || '',
    start_date:     project?.start_date     || '',
    end_date:       project?.end_date       || '',
  })
  const [saving, setSaving] = useState(false)
  const [error, setError]   = useState('')

  const isDupe = form.project_number.trim() !== '' && projects.some(
    p => p.project_number === form.project_number.trim() && p.id !== project?.id
  )

  function set(field) { return e => setForm(f => ({ ...f, [field]: e.target.value })) }

  async function save() {
    if (!form.name.trim()) return
    setError('')
    setSaving(true)
    if (isDemo) {
      setTimeout(() => { setSaving(false); onSaved() }, 400)
      return
    }

    const NUMERIC = ['est_amount','client_owed','client_paid','team_owed','team_paid']
    const payload = { ...form }
    NUMERIC.forEach(k => { payload[k] = payload[k] === '' ? null : Number(payload[k]) })
    if (!payload.client_id)  payload.client_id  = null
    if (!payload.product_id) payload.product_id = null
    if (!payload.start_date) payload.start_date = null
    if (!payload.end_date)   payload.end_date   = null

    const { error: err } = await supabase.from('projects').update(payload).eq('id', project.id)

    setSaving(false)
    if (err) { setError(err.message); return }
    onSaved()
  }

  return (
    <Modal
      title={`Edit — ${project.name}`}
      onClose={onClose}
      footer={
        <>
          {error && <span style={{ color: 'var(--red)', fontSize: '0.82rem', flex: 1 }}>{error}</span>}
          <button className="btn btn-ghost" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" onClick={save} disabled={saving}>
            {saving ? 'Saving…' : 'Save changes'}
          </button>
        </>
      }
    >
      <div className="form-grid">
        <FormGroup label="Project #">
          <input value={form.project_number} onChange={set('project_number')} placeholder="e.g. 8037" />
          {isDupe && (
            <div style={{
              marginTop: 5, padding: '5px 8px',
              background: 'var(--amber-bg)', border: '1px solid var(--amber)',
              borderRadius: 6, fontSize: '0.78rem', color: 'var(--amber)',
            }}>
              Project #{form.project_number} already exists — you can still save with this number.
            </div>
          )}
        </FormGroup>
        <FormGroup label="Project name">
          <input value={form.name} onChange={set('name')} placeholder="e.g. FB Posts 52" />
        </FormGroup>
        <FormGroup label="Client" full>
          <select value={form.client_id} onChange={set('client_id')}>
            {clients.map(c => <option key={c.id} value={c.id}>{c.company}</option>)}
          </select>
        </FormGroup>
        <FormGroup label="Product">
          <select value={form.product_id} onChange={set('product_id')}>
            <option value="">— Select product —</option>
            {products.map(p => (
              <option key={p.id} value={p.id}>
                {p.type}{p.name ? ` | ${p.name}` : ''}
              </option>
            ))}
          </select>
        </FormGroup>
        <FormGroup label="Category">
          <select value={form.category} onChange={set('category')}>
            {CATEGORY_OPTIONS.map(opt => (
              <option key={opt.value} value={opt.value}>{opt.label}</option>
            ))}
          </select>
        </FormGroup>
        <FormGroup label="Priority">
          <select value={form.priority} onChange={set('priority')}>
            {PRIORITIES.map(p => <option key={p} value={p}>{p}</option>)}
          </select>
        </FormGroup>
        <FormGroup label="Area">
          <input value={form.area} onChange={set('area')} placeholder="e.g. Social, Web, Print" />
        </FormGroup>

        <div className="full" style={{ gridColumn: '1/-1', borderTop: '1px solid var(--border)', margin: '4px -20px 0', padding: '16px 20px 0' }}>
          <div className="text-xs text-dim fw-600" style={{ letterSpacing: '0.08em', textTransform: 'uppercase', marginBottom: 12 }}>Status fields</div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4,1fr)', gap: 12 }}>
            <FormGroup label="Proof status">
              <select value={form.proof_status} onChange={set('proof_status')}>
                {PROOF_STATUSES.map(s => <option key={s} value={s}>{s}</option>)}
              </select>
            </FormGroup>
            <FormGroup label="Invoice status">
              <select value={form.inv_status} onChange={set('inv_status')}>
                {INV_STATUSES.map(s => <option key={s} value={s}>{s}</option>)}
              </select>
            </FormGroup>
            <FormGroup label="Collect status">
              <select value={form.collect_status} onChange={set('collect_status')}>
                {COLLECT_STATUSES.map(s => <option key={s} value={s}>{s}</option>)}
              </select>
            </FormGroup>
            <FormGroup label="Est status">
              <select value={form.est_status} onChange={set('est_status')}>
                {['Open','In Progress','Approved'].map(s => <option key={s} value={s}>{s}</option>)}
              </select>
            </FormGroup>
          </div>
        </div>

        <div className="full" style={{ gridColumn: '1/-1', borderTop: '1px solid var(--border)', margin: '4px -20px 0', padding: '16px 20px 0' }}>
          <div className="text-xs text-dim fw-600" style={{ letterSpacing: '0.08em', textTransform: 'uppercase', marginBottom: 12 }}>Financials</div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4,1fr)', gap: 12 }}>
            <FormGroup label="Est amount"><input type="number" value={form.est_amount}  onChange={set('est_amount')} /></FormGroup>
            <FormGroup label="Client owed"><input type="number" value={form.client_owed} onChange={set('client_owed')} /></FormGroup>
            <FormGroup label="Client paid"><input type="number" value={form.client_paid} onChange={set('client_paid')} /></FormGroup>
            <FormGroup label="Team owed"><input type="number" value={form.team_owed}   onChange={set('team_owed')} /></FormGroup>
            <FormGroup label="Team paid"><input type="number" value={form.team_paid}   onChange={set('team_paid')} /></FormGroup>
          </div>
        </div>

        <FormGroup label="Start date">
          <input type="date" value={form.start_date} onChange={set('start_date')} />
        </FormGroup>
        <FormGroup label="End date">
          <input type="date" value={form.end_date} onChange={set('end_date')} />
        </FormGroup>
      </div>
    </Modal>
  )
}
