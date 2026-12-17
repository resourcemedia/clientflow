import { useState, useEffect, useLayoutEffect, useRef } from 'react'
import { supabase } from '../lib/supabase'

const SAVE_DELAY = 600 // ms after the last keystroke

// Paper colors are fixed so a note looks the same in light and dark themes.
const PAPER = { bg: '#fef7c3', edge: '#e6dc9a', ink: '#3b2f0b', faint: '#8a7a3a', error: '#b91c1c' }

export default function StickyNotesPage() {
  useEffect(() => { document.title = 'Sticky Notes' }, [])
  const [notes, setNotes]         = useState([])
  const [loading, setLoading]     = useState(true)
  const [message, setMessage]     = useState('')   // load / add / delete / reorder problems
  const [failedIds, setFailedIds] = useState([])   // notes whose text has not been saved
  const [focusId, setFocusId]     = useState(null) // newly added note
  const [dragId, setDragId]       = useState(null)
  const [overId, setOverId]       = useState(null)

  // Always-current copy for async handlers (avoids stale closures)
  const notesRef = useRef(notes)
  const unsaved  = useRef(new Map()) // id -> latest text not yet confirmed by the database
  const timers   = useRef(new Map()) // id -> pending save timer
  const inFlight = useRef(new Set()) // ids with a text save running
  const adding   = useRef(false)
  const ordering = useRef(false)

  function commit(next) { notesRef.current = next; setNotes(next) }

  useEffect(() => { load() }, [])

  async function load() {
    setLoading(true)
    const { data, error } = await supabase
      .from('sticky_notes')
      .select('id, body, sort_order')
      .order('sort_order', { ascending: true })
      .order('created_at', { ascending: true })
    if (error) {
      console.error('[StickyNotes] load failed:', error)
      setMessage("Couldn't load your notes. Refresh the page to try again.")
    }
    commit(data || [])
    setLoading(false)
  }

  // ── text autosave ───────────────────────────────────────────────────────
  // Saves after a pause in typing, on blur, and when leaving the page, so it
  // never depends on blur alone. A failed save keeps the typed text on screen.
  function editBody(id, body) {
    commit(notesRef.current.map(n => n.id === id ? { ...n, body } : n))
    unsaved.current.set(id, body)
    clearTimeout(timers.current.get(id))
    timers.current.set(id, setTimeout(() => saveBody(id), SAVE_DELAY))
  }

  async function saveBody(id) {
    clearTimeout(timers.current.get(id))
    timers.current.delete(id)
    if (!unsaved.current.has(id) || inFlight.current.has(id)) return
    const body = unsaved.current.get(id)
    inFlight.current.add(id)
    const { data, error } = await supabase
      .from('sticky_notes').update({ body }).eq('id', id).select('id')
    inFlight.current.delete(id)
    if (!unsaved.current.has(id)) return // note was deleted meanwhile
    if (error || !data?.length) {
      console.error('[StickyNotes] save failed:', error || 'no row updated')
      setFailedIds(prev => prev.includes(id) ? prev : [...prev, id])
      return
    }
    setFailedIds(prev => prev.filter(x => x !== id))
    if (unsaved.current.get(id) === body) unsaved.current.delete(id)
    else saveBody(id) // typed more while saving
  }

  useEffect(() => {
    function warn(e) { if (unsaved.current.size) { e.preventDefault(); e.returnValue = '' } }
    window.addEventListener('beforeunload', warn)
    return () => {
      window.removeEventListener('beforeunload', warn)
      ;[...unsaved.current.keys()].forEach(saveBody)
    }
  }, [])

  // ── add / delete ────────────────────────────────────────────────────────
  async function addNote() {
    if (adding.current) return
    adding.current = true
    setMessage('')
    const first = notesRef.current.reduce((min, n) => Math.min(min, n.sort_order), 10)
    const { data, error } = await supabase
      .from('sticky_notes')
      .insert({ body: '', sort_order: first - 10 })
      .select('id, body, sort_order')
      .single()
    adding.current = false
    if (error) {
      console.error('[StickyNotes] add failed:', error)
      setMessage("Couldn't add a note. Try again.")
      return
    }
    commit([data, ...notesRef.current])
    setFocusId(data.id)
  }

  async function deleteNote(id) {
    const index = notesRef.current.findIndex(n => n.id === id)
    const note = notesRef.current[index]
    if (!note) return
    if (note.body.trim() && !window.confirm('Delete this note?')) return
    const pending = unsaved.current.has(id)
    clearTimeout(timers.current.get(id))
    unsaved.current.delete(id)
    setMessage('')
    commit(notesRef.current.filter(n => n.id !== id))
    const { error } = await supabase.from('sticky_notes').delete().eq('id', id)
    if (error) {
      console.error('[StickyNotes] delete failed:', error)
      const restored = [...notesRef.current]
      restored.splice(index, 0, note)
      commit(restored)
      if (pending) editBody(id, note.body)
      setMessage("Couldn't delete that note. Try again.")
    }
  }

  // ── drag-and-drop ───────────────────────────────────────────────────────
  function endDrag() { setDragId(null); setOverId(null) }

  async function dropOn(targetId) {
    const movedId = dragId
    endDrag()
    if (!movedId || movedId === targetId || ordering.current) return
    const before = notesRef.current
    const list = [...before]
    const toIdx = list.findIndex(n => n.id === targetId)
    const [moved] = list.splice(list.findIndex(n => n.id === movedId), 1)
    list.splice(toIdx, 0, moved)

    const oldOrder = new Map(before.map(n => [n.id, n.sort_order]))
    const renumbered = list.map((n, i) => ({ ...n, sort_order: i * 10 }))
    const changed = renumbered.filter(n => n.sort_order !== oldOrder.get(n.id))
    ordering.current = true
    setMessage('')
    commit(renumbered)
    const results = await Promise.all(changed.map(n =>
      supabase.from('sticky_notes').update({ sort_order: n.sort_order }).eq('id', n.id)
    ))
    ordering.current = false
    const failed = results.find(r => r.error)
    if (failed) {
      console.error('[StickyNotes] reorder failed:', failed.error)
      setMessage("Couldn't save the new order. Refresh the page and try again.")
    }
  }

  // ── render ──────────────────────────────────────────────────────────────
  return (
    <div className="fade-in">
      <div className="topbar">
        <div className="topbar-title">Sticky Notes</div>
        <button className="btn btn-ghost" onClick={addNote}>+ Add note</button>
      </div>

      <div className="page-content">
        {message && (
          <div role="alert" style={{ color: 'var(--red)', fontSize: 13, marginBottom: 16 }}>{message}</div>
        )}
        {loading ? (
          <div className="empty-state"><div className="text-dim">Loading…</div></div>
        ) : notes.length === 0 ? (
          !message && (
            <div className="empty-state">
              <div>No sticky notes.</div>
              <button className="btn btn-ghost btn-sm" onClick={addNote}>+ Add note</button>
            </div>
          )
        ) : (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(230px, 1fr))', gap: 16 }}>
            {notes.map(note => (
              <StickyNote
                key={note.id}
                note={note}
                autoFocus={note.id === focusId}
                failed={failedIds.includes(note.id)}
                isDragging={dragId === note.id}
                isDropTarget={overId === note.id && dragId !== null && dragId !== note.id}
                onEdit={body => editBody(note.id, body)}
                onSaveNow={() => saveBody(note.id)}
                onDelete={() => deleteNote(note.id)}
                onDragStart={() => setDragId(note.id)}
                onDragOver={e => { if (dragId) { e.preventDefault(); setOverId(note.id) } }}
                onDrop={e => { if (dragId) { e.preventDefault(); dropOn(note.id) } }}
                onDragEnd={endDrag}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

// ── SINGLE NOTE ───────────────────────────────────────────────────────────
// Only the top strip is draggable, so selecting text in the note still works.
function StickyNote({ note, autoFocus, failed, isDragging, isDropTarget, onEdit, onSaveNow, onDelete, onDragStart, onDragOver, onDrop, onDragEnd }) {
  const cardRef = useRef(null)
  const textRef = useRef(null)

  // Grow with the text instead of scrolling inside the note
  useLayoutEffect(() => {
    function fit() {
      const el = textRef.current
      if (!el) return
      el.style.height = 'auto'
      el.style.height = `${el.scrollHeight}px`
    }
    fit()
    window.addEventListener('resize', fit)
    return () => window.removeEventListener('resize', fit)
  }, [note.body])

  return (
    <div
      ref={cardRef}
      onDragOver={onDragOver}
      onDrop={onDrop}
      style={{
        display: 'flex', flexDirection: 'column', minHeight: 230, minWidth: 0,
        background: PAPER.bg, border: `1px solid ${PAPER.edge}`, boxShadow: 'var(--shadow)',
        opacity: isDragging ? 0.4 : 1,
        outline: isDropTarget ? '2px solid var(--accent)' : undefined,
      }}
    >
      <div
        draggable
        title="Drag to reorder"
        onDragStart={e => {
          e.dataTransfer.effectAllowed = 'move'
          e.dataTransfer.setData('text/plain', 'sticky-note')
          e.dataTransfer.setDragImage(cardRef.current, 20, 14)
          onDragStart()
        }}
        onDragEnd={onDragEnd}
        style={{
          display: 'flex', alignItems: 'center', justifyContent: 'space-between',
          padding: '4px 4px 0 12px', cursor: 'grab', userSelect: 'none', color: PAPER.faint,
        }}
      >
        <span aria-hidden="true" style={{ fontSize: 15 }}>⠿</span>
        <button
          onClick={onDelete}
          aria-label="Delete note"
          title="Delete note"
          style={{
            width: 28, height: 28, border: 'none', background: 'none',
            color: PAPER.faint, fontSize: 18, lineHeight: 1, cursor: 'pointer',
          }}
        >×</button>
      </div>
      <textarea
        ref={textRef}
        value={note.body}
        autoFocus={autoFocus}
        aria-label="Sticky note"
        onChange={e => onEdit(e.target.value)}
        onBlur={onSaveNow}
        style={{
          flex: '1 0 auto', width: '100%', minHeight: 170, padding: '4px 16px 16px',
          border: 'none', borderRadius: 0, boxShadow: 'none', background: 'transparent',
          color: PAPER.ink, fontSize: 14, resize: 'none', overflow: 'hidden',
        }}
      />
      {failed && (
        <div role="alert" style={{ padding: '0 16px 12px', fontSize: 12, color: PAPER.error }}>
          Not saved.{' '}
          <button
            onClick={onSaveNow}
            style={{ border: 'none', background: 'none', padding: 0, font: 'inherit', color: 'inherit', textDecoration: 'underline', cursor: 'pointer' }}
          >Try again</button>
        </div>
      )}
    </div>
  )
}
