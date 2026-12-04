import React, { useState, useEffect, useCallback, lazy, Suspense } from 'react'
import { Check, Calendar, MapPin } from 'lucide-react'
import { supabase } from './supabase'
import AdminGate from './AdminGate.jsx'
import { FONT, DISPLAY, SERIF, SANS, INPUT, fmtDate, fmtTime, groupFieldsBySection, LoadingScreen, NotFound } from './shared.jsx'

const AdminDashboard = lazy(() => import('./AdminDashboard.jsx'))

// Fire-and-forget entry into Portal's shared activity feed (activity_log table).
// Anon inserts are allowed there as long as auth_user_id is left null.
function logActivity(description, action) {
  supabase.from('activity_log').insert({ description, action }).then(() => {})
}


// Grid for single/multiple-choice and checkbox options. Uses CSS grid auto-fill
// (based on the actual rendered container width) instead of a Tailwind sm:
// breakpoint (based on viewport width) -- the latter never kicks in inside a
// narrow Wix embed box even when there's plenty of room in the card itself.
const CHOICE_GRID = { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(160px, 1fr))', columnGap: '2rem', rowGap: '0.75rem' }

// ─── Form: Question input renderer ────────────────────────────────────────────

// Month / day / year drop-downs in place of the browser's date box, so a year can't be mistyped (a form once came in as year 0007).
// The answer is saved as YYYY-MM-DD, the same as before, and stays empty until all three are chosen.
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
function DateSelects({ value, onChange, fixedMonth }) {
  // fixedMonth ('2027-03'): the month and year are pre-filled and locked, only the day is chosen
  const fm = /^(\d{4})-(\d{2})$/.exec(fixedMonth || '')
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value || '')
  const [y, setY] = useState(fm ? fm[1] : m ? m[1] : '')
  const [mo, setMo] = useState(fm ? fm[2] : m ? m[2] : '')
  const [d, setD] = useState(m ? m[3] : '')
  const thisYear = new Date().getFullYear()
  const years = []
  for (let i = thisYear - 2; i <= thisYear + 8; i++) years.push(String(i))
  const daysIn = y && mo ? new Date(Number(y), Number(mo), 0).getDate() : 31
  const update = (ny, nmo, nd) => {
    const maxDay = ny && nmo ? new Date(Number(ny), Number(nmo), 0).getDate() : 31
    if (nd && Number(nd) > maxDay) nd = ''
    setY(ny); setMo(nmo); setD(nd)
    onChange(ny && nmo && nd ? ny + '-' + nmo + '-' + nd : '')
  }
  if (fm) {
    return (
      <div className="flex gap-2 flex-wrap items-center">
        <span className="text-base font-bold text-[#886c44]" style={SANS}>{MONTHS[Number(fm[2]) - 1]} {fm[1]}</span>
        <select aria-label="Day" value={d} onChange={e => update(y, mo, e.target.value)} className={INPUT.replace('w-full', 'min-w-0')} style={{ ...SANS, flex: '1 1 120px' }}>
          <option value="">Choose a day</option>
          {Array.from({ length: daysIn }, (_, i) => String(i + 1).padStart(2, '0')).map(dd => <option key={dd} value={dd}>{Number(dd)}</option>)}
        </select>
      </div>
    )
  }
  return (
    <div className="flex gap-2 flex-wrap">
      <select aria-label="Month" value={mo} onChange={e => update(y, e.target.value, d)} className={INPUT.replace('w-full', 'min-w-0')} style={{ ...SANS, flex: '2 1 150px' }}>
        <option value="">Month</option>
        {MONTHS.map((name, i) => <option key={name} value={String(i + 1).padStart(2, '0')}>{name}</option>)}
      </select>
      <select aria-label="Day" value={d} onChange={e => update(y, mo, e.target.value)} className={INPUT.replace('w-full', 'min-w-0')} style={{ ...SANS, flex: '1 1 90px' }}>
        <option value="">Day</option>
        {Array.from({ length: daysIn }, (_, i) => String(i + 1).padStart(2, '0')).map(dd => <option key={dd} value={dd}>{Number(dd)}</option>)}
      </select>
      <select aria-label="Year" value={y} onChange={e => update(e.target.value, mo, d)} className={INPUT.replace('w-full', 'min-w-0')} style={{ ...SANS, flex: '1 1 110px' }}>
        <option value="">Year</option>
        {years.map(yy => <option key={yy} value={yy}>{yy}</option>)}
      </select>
    </div>
  )
}

function QuestionInput({ question: q, value, onChange, errors = {} }) {
  switch (q.type) {
    case 'group':
      return (
        <div className="space-y-5">
          {(q.parts || []).map(part => (
            <div key={part.id}>
              <p className="text-sm text-[#6b6152] mb-1.5">
                {part.label}
                {part.required && <span className="text-red-500 ml-1">*</span>}
              </p>
              {errors[part.id] && <p className="text-xs text-red-500 font-bold mb-1">Required.</p>}
              <QuestionInput
                question={part}
                value={value?.[part.id]}
                onChange={v => onChange({ ...(value || {}), [part.id]: v })}
              />
            </div>
          ))}
        </div>
      )

    case 'short_text':
      return <input type="text" value={value || ''} onChange={e => onChange(e.target.value)} placeholder="Your answer" className={INPUT} style={SANS} />

    case 'long_text':
      return <textarea value={value || ''} onChange={e => onChange(e.target.value)} placeholder="Your answer" className={INPUT} rows={4} style={SANS} />

    case 'single_choice':
    case 'multiple_choice': {
      // "Other" always opens a box to say more, and so does every answer to "How did you hear about us?" (optional there).
      // The answer is saved as "Option: what they typed", or just "Option" when the box is left empty.
      const hearQ = /hear about us/i.test(q.label || '')
      const withDetail = o => o === 'Other' || hearQ
      const chosen = (q.options || []).find(o => value === o || (withDetail(o) && typeof value === 'string' && value.startsWith(o + ': '))) || null
      const isSelected = opt => chosen === opt
      const detail = chosen && value !== chosen ? String(value).slice(chosen.length + 2) : ''
      const otherBox = chosen && withDetail(chosen) && (
        <input type="text" value={detail} placeholder={hearQ ? 'Where? (optional)' : 'Please tell us more'}
          onChange={e => onChange(e.target.value.trim() ? chosen + ': ' + e.target.value : chosen)}
          className={INPUT + ' mt-3'} style={SANS} />
      )
      if (q.as_dropdown) {
        return (
          <>
            <select value={chosen || ''} onChange={e => onChange(e.target.value)} className={INPUT} style={SANS}>
              <option value="" disabled>Choose an option…</option>
              {(q.options || []).map((opt, i) => <option key={i} value={opt}>{opt}</option>)}
            </select>
            {otherBox}
          </>
        )
      }
      return (
        <>
          <div style={CHOICE_GRID}>
            {(q.options || []).map((opt, i) => (
              <button key={i} type="button" onClick={() => onChange(opt === chosen ? value : opt)}
                className="flex items-center gap-2.5 text-left" style={SANS}>
                <span className={`w-4 h-4 rounded-full border flex-shrink-0 flex items-center justify-center ${isSelected(opt) ? 'border-[#886c44]' : 'border-[#999]'}`}>
                  {isSelected(opt) && <span className="w-2 h-2 rounded-full bg-[#886c44]" />}
                </span>
                <span className="text-[15px] text-[#3a3226]">{opt}</span>
              </button>
            ))}
          </div>
          {otherBox}
        </>
      )
    }

    case 'checkboxes': {
      const arr = Array.isArray(value) ? value : []
      return (
        <div style={CHOICE_GRID}>
          {(q.options || []).map((opt, i) => {
            const checked = arr.includes(opt)
            return (
              <button key={i} type="button"
                onClick={() => onChange(checked ? arr.filter(v => v !== opt) : [...arr, opt])}
                className="flex items-center gap-2.5 text-left" style={SANS}>
                <span className={`w-4 h-4 rounded-sm border flex-shrink-0 flex items-center justify-center ${checked ? 'bg-[#886c44] border-[#886c44]' : 'border-[#999] bg-white'}`}>
                  {checked && <Check size={11} className="text-white" strokeWidth={3} />}
                </span>
                <span className="text-[15px] text-[#3a3226]">{opt}</span>
              </button>
            )
          })}
        </div>
      )
    }

    case 'yes_no':
      return (
        <div className="flex gap-3">
          {['Yes', 'No'].map(opt => (
            <button key={opt} type="button" onClick={() => onChange(opt)}
              className={`px-8 py-4 rounded-sm text-base font-bold border-2 transition ${value === opt ? 'bg-[#886c44] border-[#886c44] text-white' : 'bg-white border-[#886c44]/30 text-[#2c2418] hover:border-[#886c44]'}`}
              style={SANS}>{opt}</button>
          ))}
        </div>
      )

    case 'rating':
      return (
        <div className="flex gap-2 flex-wrap">
          {[1, 2, 3, 4, 5].map(n => (
            <button key={n} type="button" onClick={() => onChange(String(n))}
              className={`w-14 h-14 rounded-sm border-2 text-base font-bold transition ${String(n) === value ? 'bg-[#886c44] border-[#886c44] text-white' : 'bg-white border-[#886c44]/30 text-[#2c2418] hover:border-[#886c44]'}`}
              style={SANS}>{n}</button>
          ))}
          <span className="self-center text-sm font-bold text-[#9e8b6f] ml-1">1 = poor · 5 = excellent</span>
        </div>
      )

    case 'date':
      return <DateSelects value={value} onChange={onChange} fixedMonth={q.fixed_month} />

    default:
      return null
  }
}

// ─── Form: Results summary ─────────────────────────────────────────────────────

// Renders the aggregated summary content for one question (label + values across all responses).
// Returns null if nobody answered it. No outer border/margin — caller wraps it.
// getVal defaults to reading r.answers[q.id]; group parts pass a getter that reaches into the nested answer.
function renderQuestionSummary(q, responses, getVal) {
  getVal = getVal || (r => r.answers?.[q.id])
  const vals = responses
    .map(getVal)
    .filter(v => v !== undefined && v !== '' && v !== null && !(Array.isArray(v) && v.length === 0))
  if (!vals.length) return null

  if (q.type === 'short_text' || q.type === 'long_text') {
    return (
      <>
        <p className="text-base font-bold text-[#2c2418] mb-3">{q.label}</p>
        <div className="space-y-2">
          {vals.map((v, i) => <p key={i} className="text-base text-[#2c2418] p-3 bg-[#faf8f4] rounded-sm">{v}</p>)}
        </div>
      </>
    )
  }

  if (q.type === 'single_choice' || q.type === 'multiple_choice' || q.type === 'yes_no') {
    const opts = q.type === 'yes_no' ? ['Yes', 'No'] : (q.options || [])
    const counts = {}
    opts.forEach(o => { counts[o] = 0 })
    vals.forEach(v => {
      if (counts[v] !== undefined) counts[v]++
      else if (typeof v === 'string') { const o = opts.find(x => v.startsWith(x + ': ')); if (o) counts[o]++ }
    })
    return (
      <>
        <p className="text-base font-bold text-[#2c2418] mb-4">{q.label}</p>
        <div className="space-y-3">
          {opts.map((opt, i) => {
            const c = counts[opt] || 0
            const pct = vals.length > 0 ? Math.round((c / vals.length) * 100) : 0
            return (
              <div key={i}>
                <div className="flex justify-between text-sm mb-1">
                  <span className="font-bold text-[#2c2418]">{opt}</span>
                  <span className="font-bold text-[#886c44]">{c} ({pct}%)</span>
                </div>
                <div className="h-2 bg-[#f0e6d8] rounded-full">
                  <div className="h-2 bg-[#886c44] rounded-full transition-all" style={{ width: `${pct}%` }} />
                </div>
              </div>
            )
          })}
        </div>
      </>
    )
  }

  if (q.type === 'checkboxes') {
    const opts = q.options || []
    const counts = {}; opts.forEach(o => { counts[o] = 0 })
    vals.forEach(arr => { if (Array.isArray(arr)) arr.forEach(a => { if (counts[a] !== undefined) counts[a]++ }) })
    return (
      <>
        <p className="text-base font-bold text-[#2c2418] mb-4">{q.label}</p>
        <div className="space-y-3">
          {opts.map((opt, i) => {
            const c = counts[opt] || 0
            const pct = vals.length > 0 ? Math.round((c / vals.length) * 100) : 0
            return (
              <div key={i}>
                <div className="flex justify-between text-sm mb-1">
                  <span className="font-bold text-[#2c2418]">{opt}</span>
                  <span className="font-bold text-[#886c44]">{c} ({pct}%)</span>
                </div>
                <div className="h-2 bg-[#f0e6d8] rounded-full">
                  <div className="h-2 bg-[#886c44] rounded-full transition-all" style={{ width: `${pct}%` }} />
                </div>
              </div>
            )
          })}
        </div>
      </>
    )
  }

  if (q.type === 'rating') {
    const nums = vals.map(Number).filter(n => !isNaN(n) && n >= 1 && n <= 5)
    const avg = nums.length ? (nums.reduce((a, b) => a + b, 0) / nums.length).toFixed(1) : '—'
    const dist = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 }
    nums.forEach(n => { dist[n] = (dist[n] || 0) + 1 })
    return (
      <>
        <p className="text-base font-bold text-[#2c2418] mb-2">{q.label}</p>
        <p className="text-4xl font-bold text-[#886c44] mb-5">{avg}<span className="text-base font-bold text-[#9e8b6f]"> / 5</span></p>
        <div className="space-y-2">
          {[5, 4, 3, 2, 1].map(star => {
            const c = dist[star] || 0
            const pct = nums.length ? Math.round((c / nums.length) * 100) : 0
            return (
              <div key={star} className="flex items-center gap-3">
                <span className="text-sm font-bold text-[#2c2418] w-3">{star}</span>
                <div className="flex-1 h-2 bg-[#f0e6d8] rounded-full">
                  <div className="h-2 bg-[#886c44] rounded-full" style={{ width: `${pct}%` }} />
                </div>
                <span className="text-sm font-bold text-[#886c44] w-6 text-right">{c}</span>
              </div>
            )
          })}
        </div>
      </>
    )
  }

  if (q.type === 'date') {
    return (
      <>
        <p className="text-base font-bold text-[#2c2418] mb-3">{q.label}</p>
        <div className="space-y-1">
          {vals.map((v, i) => <p key={i} className="text-base font-bold text-[#886c44]">{v}</p>)}
        </div>
      </>
    )
  }

  return null
}

// Summary content for one field, handling 'group' fields by nesting each part's summary
// under the group's own heading. Returns null if nobody answered anything in it.
function fieldSummaryContent(q, responses) {
  if (q.type === 'group') {
    const parts = (q.parts || [])
      .map(part => ({ part, content: renderQuestionSummary(part, responses, r => r.answers?.[q.id]?.[part.id]) }))
      .filter(x => x.content)
    if (!parts.length) return null
    return (
      <>
        {q.label && <p className="text-base font-bold text-[#2c2418] mb-4">{q.label}</p>}
        <div className="space-y-6">
          {parts.map(({ part, content }) => <div key={part.id}>{content}</div>)}
        </div>
      </>
    )
  }
  return renderQuestionSummary(q, responses)
}

function FormSummary({ form, responses }) {
  if (!responses.length) return null
  const total = responses.length
  const groups = groupFieldsBySection(form.fields || [])

  return (
    <div className="bg-[#faf8f3] p-8 rounded-md border border-[#886c44] max-w-2xl">
      <h3 className="text-2xl font-normal text-[#2c2418] mb-1" style={SERIF}>Responses so far</h3>
      <p className="text-sm text-[#9e8b6f] font-bold mb-8">{total} response{total !== 1 ? 's' : ''} total</p>

      {groups.map((g, gi) => {
        if (!g.section) {
          const q = g.fields[0]
          const content = fieldSummaryContent(q, responses)
          if (!content) return null
          return (
            <div key={q.id} className="mb-8 pb-8 border-b border-[#e8e4dc] last:border-0 last:mb-0 last:pb-0">
              {content}
            </div>
          )
        }
        const blocks = g.fields.map(q => ({ q, content: fieldSummaryContent(q, responses) })).filter(b => b.content)
        if (!blocks.length) return null
        return (
          <div key={gi} className="mb-8 pb-8 border-b border-[#e8e4dc] last:border-0 last:mb-0 last:pb-0">
            <p className="text-lg font-normal text-[#2c2418] mb-4" style={SERIF}>{g.section}</p>
            <div className="space-y-6">
              {blocks.map(({ q, content }) => <div key={q.id}>{content}</div>)}
            </div>
          </div>
        )
      })}
    </div>
  )
}

// ─── Form: optional free-text note attached to any question ───────────────────
// Stored alongside the answer as `${question.id}__note` in the same answers
// blob, so it needs no schema change. Starts collapsed; opens if it already
// has a value (e.g. navigating back after a validation error).

function QuestionNote({ value, onChange }) {
  const [open, setOpen] = useState(Boolean(value))
  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)}
        className="mt-4 text-xs font-bold text-[#9e8b6f] hover:text-[#886c44] transition">
        + Add notes (optional)
      </button>
    )
  }
  return (
    <textarea value={value || ''} onChange={e => onChange(e.target.value)} placeholder="Additional notes…"
      className={`${INPUT} mt-4`} rows={2} style={SANS} />
  )
}

// ─── Form: grouped question list (plain questions + per-person template sections) ──

function FormFields({ form, answers, errors, onAnswer }) {
  const groups = groupFieldsBySection(form.fields || [])

  return (
    <div className="space-y-7">
      {groups.map((g, gi) => {
        if (!g.section) {
          const q = g.fields[0]
          return (
            <div key={q.id} className={`transition ${errors[q.id] ? 'ring-2 ring-red-400 rounded-md p-3 -m-3' : ''}`}>
              <p className="text-sm font-bold text-[#2c2418] mb-2">
                {q.label}
                {q.required && <span className="text-red-500 ml-1">*</span>}
              </p>
              {errors[q.id] && <p className="text-xs text-red-500 font-bold mb-2">Required.</p>}
              <QuestionInput question={q} value={answers[q.id]} onChange={v => onAnswer(q, v)} errors={errors} />
              {q.type !== 'short_text' && q.type !== 'long_text' && (
                <QuestionNote value={answers[q.id + '__note']} onChange={v => onAnswer({ id: q.id + '__note' }, v)} />
              )}
            </div>
          )
        }

        const email = g.fields[0]?.sectionEmail
        // A form can ask for gold, bold section headings with more room around them (sectionStyle: 'gold' on the section's first field)
        // and a short paragraph under the heading (sectionText).
        const gold = g.fields[0]?.sectionStyle === 'gold'
        const sectionText = g.fields[0]?.sectionText
        return (
          <div key={gi} className={gold ? 'border-t border-[#e8e4dc] pt-10 mt-4 first:border-0 first:pt-0 first:mt-0' : 'border-t border-[#e8e4dc] pt-6 first:border-0 first:pt-0'}>
            {gold
              ? <p className="text-xl font-bold text-[#886c44] pb-2 mb-4 border-b-2 border-[#886c44]/40" style={SERIF}>{g.section}</p>
              : <p className="text-lg font-normal text-[#2c2418] mb-0.5" style={SERIF}>{g.section}</p>}
            {email && <p className="text-sm text-[#9e8b6f] font-bold mb-3">{email}</p>}
            {sectionText && <p className="text-[15px] text-[#6b6152] leading-relaxed mb-5" style={SANS}>{sectionText}</p>}
            <div className="space-y-5">
              {g.fields.map((q, qi) => (
                <div key={q.id} className={`pt-4 first:pt-0 border-t first:border-0 border-[#e8e4dc] ${errors[q.id] ? 'ring-2 ring-red-400 rounded-md p-2 -m-2' : ''}`}>
                  <p className="text-sm font-bold text-[#2c2418] mb-2">
                    {q.label}
                    {q.required && <span className="text-red-500 ml-1">*</span>}
                  </p>
                  {q.text && <p className="text-[15px] text-[#3a3226] leading-relaxed mb-3" style={SANS}>{q.text}</p>}
                  {errors[q.id] && <p className="text-xs text-red-500 font-bold mb-2">Required.</p>}
                  <QuestionInput question={q} value={answers[q.id]} onChange={v => onAnswer(q, v)} errors={errors} />
                  {q.id === 'pt4addr1' && (
                    // Pre-booking form: the second signer lives at the same address as the first one.
                    <button
                      type="button"
                      disabled={!String(answers.ps4addr1 || '').trim()}
                      onClick={() => onAnswer(q, String(answers.ps4addr1 || '').trim())}
                      className="mt-2 text-sm font-bold text-[#886c44] border border-[#d9cdb6] rounded-sm px-3 py-1.5 bg-white disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                      Same as above
                    </button>
                  )}
                  {q.type !== 'short_text' && q.type !== 'long_text' && !q.noNote && (
                    <QuestionNote value={answers[q.id + '__note']} onChange={v => onAnswer({ id: q.id + '__note' }, v)} />
                  )}
                </div>
              ))}
            </div>
          </div>
        )
      })}
    </div>
  )
}

// ─── Volunteer: Form Page ──────────────────────────────────────────────────────

function FormPage({ id }) {
  const [form, setForm]             = useState(null)
  const [answers, setAnswers]       = useState({})
  const [submitted, setSubmitted]   = useState(false)
  const [responses, setResponses]   = useState([])
  const [loading, setLoading]       = useState(true)
  const [submitting, setSubmitting] = useState(false)
  const [errors, setErrors]         = useState({})
  // A client sent this form by hand with a set price gets a link carrying ?send=<id>; their price and deposit are shown above the questions.
  const [terms, setTerms]           = useState(null)
  useEffect(() => {
    const send = new URLSearchParams(window.location.search).get('send')
    if (!send || !/^[0-9a-f-]{36}$/i.test(send)) return
    supabase.rpc('prebooking_terms', { p_send: send }).then(({ data }) => { if (data && (data.price_cents || data.deposit_cents)) setTerms(data) })
  }, [])

  useEffect(() => {
    const load = async () => {
      const { data: f } = await supabase.from('nsh_forms').select('*').eq('id', id).single()
      if (!f) { setLoading(false); return }
      setForm(f)
      const init = {}
      ;(f.fields || []).forEach(q => { init[q.id] = q.type === 'group' ? {} : q.type === 'checkboxes' ? [] : '' })
      setAnswers(init)
      setLoading(false)
    }
    load()
  }, [id])

  const handleSubmit = async () => {
    const errs = {}
    ;(form.fields || []).forEach(q => {
      if (q.type === 'group') {
        let groupInvalid = false
        ;(q.parts || []).forEach(part => {
          if (!part.required) return
          const v = answers[q.id]?.[part.id]
          if (Array.isArray(v) ? v.length === 0 : !String(v ?? '').trim()) { errs[part.id] = true; groupInvalid = true }
        })
        if (groupInvalid) errs[q.id] = true
        return
      }
      if (!q.required) return
      const v = answers[q.id]
      if (Array.isArray(v) ? v.length === 0 : !String(v ?? '').trim()) errs[q.id] = true
    })
    if (Object.keys(errs).length) { setErrors(errs); return }
    setErrors({})
    setSubmitting(true)
    const { error: insertError } = await supabase.from('nsh_form_responses').insert({ form_id: id, answers })
    // Tell an embedding page (e.g. northstarhouse.org) a submission was saved,
    // so it can record an ad conversion. Generic on purpose -- the parent
    // decides which form ids count; this form app stays form-agnostic.
    if (!insertError && window.parent !== window) {
      window.parent.postMessage({ type: 'nsh:form-submitted', formId: id }, '*')
    }
    // Logged to activity_log by a DB trigger on nsh_form_responses insert
    // (trg_log_form_submission_to_activity), not from here -- this used to
    // also call logActivity() client-side, which double-logged every
    // submission once that trigger was added.
    if (form.show_responses !== false) {
      const { data: res } = await supabase.from('nsh_form_responses').select('answers').eq('form_id', id)
      setResponses(res || [])
    }
    setSubmitting(false)
    setSubmitted(true)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  if (loading) return <LoadingScreen />
  if (!form)   return <NotFound />

  // A Friend of the North Star House (a $300 rental with no security deposit, sent from the Portal) gets a form worded as a thank-you to volunteers.
  const isFriend = !!(terms && terms.price_cents === 30000 && !terms.deposit_cents)
  const FRIEND_INTRO = 'Thank you for everything you give to the North Star House. Our volunteers are the heart of this place, and we are so grateful for your time, your care and your hard work. Hosting your event here is one small way we can say thank you. Please tell us a little about your event below, and we will take it from there.'

  return (
    <div className="bg-[#e6ded0] min-h-screen" style={SANS}>
      <div className="max-w-3xl mx-auto px-6 py-8">
        <div className="h-3.5 bg-[#886c44] rounded-t-sm" />
        <div className="bg-white p-8 sm:p-10">

          <h1 className="text-[28px] font-normal mb-2 text-[#2a2420] leading-tight" style={SERIF}>{isFriend ? 'Friend of the North Star House: Pre-Booking Form' : form.title}</h1>
          {isFriend ? (
            <p className="text-[15px] text-[#6b6152] mb-8 leading-relaxed" style={SANS}>{FRIEND_INTRO}</p>
          ) : form.description && (
            <p className="text-[15px] text-[#6b6152] mb-8 leading-relaxed" style={SANS}>{form.description}</p>
          )}
          {!form.description && !isFriend && <div className="mb-6" />}

          {terms && !submitted && (
            <div className="mb-8 px-6 py-5 bg-[#faf8f3] rounded-md border border-[#886c44]" style={SANS}>
              <div className="text-[13px] font-bold uppercase tracking-wide text-[#886c44] mb-2">{isFriend ? 'Our thank-you to you' : 'Your rental pricing'}</div>
              {terms.price_cents ? <div className="text-[16px] text-[#2c2418]">Event price: <strong>{'$' + (terms.price_cents / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</strong></div> : null}
              {terms.deposit_cents ? <div className="text-[16px] text-[#2c2418]">Refundable security deposit: <strong>{'$' + (terms.deposit_cents / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</strong></div> : null}
              {isFriend && <div className="text-[16px] text-[#2c2418]">No security deposit is needed.</div>}
              <div className="text-[13px] text-[#6b6152] mt-2">{isFriend ? 'This amount will be listed in your rental agreement.' : 'These amounts will be listed in your rental agreement.'}</div>
            </div>
          )}

          {submitted ? (
            <>
              <div className="flex items-center gap-3 py-5 px-6 mb-10 bg-[#faf8f3] rounded-md border border-[#886c44]">
                <Check size={22} className="text-[#886c44] flex-shrink-0" />
                <p className="text-lg text-[#2c2418] font-bold">Your response has been recorded. Thank you!</p>
              </div>
              {form.show_responses !== false && <FormSummary form={form} responses={responses} />}
            </>
          ) : (
            <div className="space-y-8">
              <FormFields
                form={form}
                answers={answers}
                errors={errors}
                onAnswer={(field, v) => {
                  setAnswers(a => ({ ...a, [field.id]: v }))
                  setErrors(e => {
                    const next = { ...e, [field.id]: false }
                    if (field.type === 'group') (field.parts || []).forEach(p => { next[p.id] = false })
                    return next
                  })
                }}
              />
            </div>
          )}

          <div className="flex justify-between items-center mt-8">
            <img src={`${import.meta.env.BASE_URL}logo.png`} alt="North Star House" className="h-10 w-auto" />
            {!submitted && (
              <button
                onClick={handleSubmit}
                disabled={submitting}
                className="px-8 py-3 bg-[#886c44] text-white rounded-md text-base font-bold hover:bg-[#6d5436] transition disabled:opacity-60">
                {submitting ? 'Submitting…' : 'Submit'}
              </button>
            )}
          </div>
        </div>
        <div className="h-1.5 bg-[#886c44] rounded-b-sm" />
      </div>
    </div>
  )
}

// ─── Volunteer: Event Page ─────────────────────────────────────────────────────

function EventPage({ id }) {
  const [event, setEvent]     = useState(null)
  const [responses, setResponses] = useState([])
  const [slots, setSlots]     = useState([])
  const [signups, setSignups] = useState({})
  // An invitation email can open this page with ?r=<answer number> so the answer is already chosen; they type their own name and tap Submit.
  const [name, setName]           = useState('')
  const [rsvpChoice, setRsvpChoice] = useState('')
  // Events that ask "member or sponsor?" (vol_events.ask_affiliation). The invitation email can pre-fill both (?g= and ?o=).
  const [affiliation, setAffiliation] = useState(() => { const g = new URLSearchParams(window.location.search).get('g'); return ['member', 'sponsor'].includes(g) ? g : '' })
  const [organization, setOrganization] = useState(() => (new URLSearchParams(window.location.search).get('o') || '').slice(0, 120))
  const [submitting, setSubmitting] = useState(false)
  const [submitted, setSubmitted] = useState(false)
  const [signedSlot, setSignedSlot]   = useState(null)
  const [expandedSlot, setExpandedSlot] = useState(null)
  const [slotName, setSlotName]       = useState('')
  const [loading, setLoading] = useState(true)

  const fetchData = useCallback(async () => {
    const { data: ev } = await supabase.from('vol_events').select('*').eq('id', id).single()
    if (!ev) { setLoading(false); return }
    setEvent(ev)
    if (ev.event_type === 'rsvp') {
      const pick = parseInt(new URLSearchParams(window.location.search).get('r') ?? '', 10)
      const opts = ev.options?.length ? ev.options : ['Attending', 'Attending +1', "Can't Make It"]
      if (Number.isInteger(pick) && opts[pick]) setRsvpChoice(opts[pick])
    }

    if (ev.event_type === 'rsvp') {
      const { data: res } = await supabase.from('vol_event_responses').select('*').eq('event_id', id).order('created_at')
      setResponses(res || [])
    } else {
      const { data: sl } = await supabase.from('vol_shift_slots').select('*').eq('event_id', id).order('sort_order')
      setSlots(sl || [])
      if (sl?.length) {
        const { data: sg } = await supabase.from('vol_slot_signups').select('*').in('slot_id', sl.map(s => s.id)).order('created_at')
        const grouped = {}
        sl.forEach(s => { grouped[s.id] = [] })
        ;(sg || []).forEach(s => { if (grouped[s.slot_id]) grouped[s.slot_id].push(s) })
        setSignups(grouped)
      }
    }
    setLoading(false)
  }, [id])

  useEffect(() => {
    fetchData()
    const ch = supabase.channel(`event-${id}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'vol_event_responses', filter: `event_id=eq.${id}` },
        p => setResponses(prev => [...prev, p.new]))
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'vol_slot_signups' },
        p => setSignups(prev => ({
          ...prev,
          [p.new.slot_id]: [...(prev[p.new.slot_id] || []), p.new]
        })))
      .subscribe()
    return () => supabase.removeChannel(ch)
  }, [id, fetchData])

  const handleRSVP = async () => {
    if (!name.trim() || !rsvpChoice || submitting) return
    const ask = !!event.ask_affiliation
    if (ask && (!affiliation || (affiliation === 'sponsor' && !organization.trim()))) return
    setSubmitting(true)
    const row = { event_id: id, name: name.trim(), response: rsvpChoice }
    if (ask) { row.affiliation = affiliation; row.organization = affiliation === 'sponsor' ? organization.trim() : null }
    await supabase.from('vol_event_responses').insert(row)
    logActivity(`New RSVP on "${event.title}": ${ask && affiliation === 'sponsor' ? organization.trim() + ' (' + name.trim() + ')' : name.trim()} — ${rsvpChoice}${ask && affiliation ? ' [' + affiliation + ']' : ''}`, 'event_rsvp')
    setSubmitting(false)
    setSubmitted(true)
  }

  const handleShiftSignup = async (slotId) => {
    if (!slotName.trim()) return
    const slot = slots.find(s => s.id === slotId)
    const current = signups[slotId] || []
    if (slot?.spots && current.length >= slot.spots) return
    const { error } = await supabase.from('vol_slot_signups').insert({ slot_id: slotId, name: slotName.trim() })
    if (!error) {
      logActivity(`New shift signup on "${event.title}": ${slotName.trim()} signed up for ${slot?.time_label || 'a shift'}`, 'event_shift_signup')
      setSignedSlot(slotId)
      setExpandedSlot(null)
      setSlotName('')
    }
  }

  if (loading) return <LoadingScreen />
  if (!event) return <NotFound />

  const isShift = event.event_type === 'shift'
  const counts = { yes: 0, plus1: 0, no: 0 }
  responses.forEach(r => { if (counts[r.response] !== undefined) counts[r.response]++ })

  const dateStr = fmtDate(event.date)
  const timeStr = fmtTime(event.time)

  return (
    <div className="min-h-screen bg-[#ece8e1]" style={FONT}>

      {/* ── Event body: one cream panel holding header + RSVP/shift card ── */}
      <div className="max-w-4xl mx-auto px-6 py-8">
       <div className="h-3.5 bg-[#886c44] rounded-t-sm" />
       <div className="bg-[#fdfbf7] rounded-b-sm p-8 sm:p-10">

        {/* Event header (with the event image beside it on wider screens) */}
        <div className={event.image_url ? 'mb-8 md:grid md:grid-cols-[minmax(0,1fr)_minmax(0,21rem)] md:gap-10 md:items-start' : ''}>
          {event.image_url && (
            <img src={event.image_url} alt={event.title} className="block w-full max-w-sm mx-auto md:max-w-none md:order-last mb-8 md:mb-0 rounded-sm shadow-sm" />
          )}
          <div>
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[#886c44] mb-5">
            {isShift ? 'Volunteer Sign-Up' : 'Event'}
          </p>

          <h1 className="text-4xl sm:text-5xl font-bold text-[#1e1a14] leading-tight mb-7" style={DISPLAY}>
            {event.title}
          </h1>

          <div className="flex flex-wrap items-center gap-x-7 gap-y-2 mb-6">
            {(dateStr || event.time) && (
              <div className="flex items-center gap-2">
                <Calendar size={14} className="text-[#886c44] flex-shrink-0" />
                <span className="text-sm font-medium text-[#2c2418]">
                  {dateStr}{dateStr && event.time ? ' · ' : ''}{event.time}
                </span>
              </div>
            )}
            <div className="flex items-center gap-2">
              <MapPin size={14} className="text-[#886c44] flex-shrink-0" />
              <span className="text-sm font-medium text-[#2c2418]">The North Star House</span>
            </div>
          </div>

          {event.description && (
            <p className={`text-base text-[#5a4a35] leading-relaxed max-w-xl ${event.image_url ? "" : "mb-8"}`}>{event.description}</p>
          )}
          </div>
        </div>

        {/* RSVP */}
        {!isShift && (
          <div className="bg-white rounded-sm border border-[#886c44] px-8 py-8">
            <div className="flex items-baseline justify-between mb-3">
              <h2 className="text-2xl font-bold text-[#1e1a14]" style={DISPLAY}>RSVP</h2>
              <p className="text-sm text-[#a08060] hidden sm:block">Let us know if you can make it</p>
            </div>
            <div className="border-t border-[#e0d5c0] mb-8" />

            {submitted ? (
              <div className="flex items-center gap-3 py-5 px-6 bg-[#fdfbf7] rounded-sm">
                <Check size={18} className="text-[#886c44] flex-shrink-0" />
                <p className="text-base font-semibold text-[#2c2418]">Thanks, {name}! Your RSVP was recorded.</p>
              </div>
            ) : (
              <div className="space-y-5 max-w-md">
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-widest text-[#a08060] mb-2">Your Name</label>
                  <input type="text" value={name} onChange={e => setName(e.target.value)}
                    placeholder="Full name"
                    className="w-full px-4 py-3 border border-[#ddd4c0] rounded-sm text-base bg-[#faf7f2] focus:outline-none focus:border-[#886c44]" />
                </div>
                {event.ask_affiliation && (
                  <div>
                    <label className="block text-xs font-semibold uppercase tracking-widest text-[#a08060] mb-2">You are RSVPing as</label>
                    <div className="flex flex-wrap gap-3">
                      {[['member', 'Member'], ['sponsor', 'Sponsor']].map(([val, label]) => (
                        <button key={val} type="button" onClick={() => setAffiliation(val)}
                          className={`flex-1 min-w-[100px] py-2.5 px-4 rounded-sm text-sm font-semibold transition border-2 ${affiliation === val ? 'bg-[#886c44] border-[#886c44] text-white' : 'bg-white border-[#ddd4c0] text-[#2c2418] hover:border-[#886c44]'}`}>{label}</button>
                      ))}
                    </div>
                    {affiliation === 'sponsor' && (
                      <input type="text" value={organization} onChange={e => setOrganization(e.target.value)} placeholder="Organization name"
                        className="mt-3 w-full px-4 py-3 border border-[#ddd4c0] rounded-sm text-base bg-[#faf7f2] focus:outline-none focus:border-[#886c44]" />
                    )}
                  </div>
                )}
                <div className="flex flex-wrap gap-3">
                  {(event.options?.length ? event.options : ['Attending', 'Attending +1', "Can't Make It"]).map(opt => {
                    const active = rsvpChoice === opt
                    return (
                      <button key={opt} type="button" onClick={() => setRsvpChoice(opt)} disabled={!name.trim()}
                        className={`flex-1 min-w-[120px] py-3 px-4 rounded-sm text-sm font-semibold transition disabled:opacity-40 border-2 ${
                          active
                            ? 'bg-[#886c44] border-[#886c44] text-white ring-2 ring-offset-2 ring-[#886c44]'
                            : 'bg-white border-[#ddd4c0] text-[#2c2418] hover:border-[#886c44]'
                        }`}>
                        {active && <Check size={14} className="inline-block mr-1.5 -mt-0.5" />}
                        {opt}
                      </button>
                    )
                  })}
                </div>
                <button onClick={handleRSVP} disabled={!name.trim() || !rsvpChoice || submitting || (!!event.ask_affiliation && (!affiliation || (affiliation === 'sponsor' && !organization.trim())))}
                  className="w-full py-3 px-4 bg-[#886c44] text-white rounded-sm text-sm font-semibold hover:bg-[#6d5436] transition disabled:opacity-40">
                  {submitting ? 'Submitting…' : 'Submit RSVP'}
                </button>
              </div>
            )}

          </div>
        )}

        {/* Shift slots */}
        {isShift && (
          <div className="bg-white rounded-sm border border-[#886c44] px-8 py-8">
            {slots.length === 0 && (
              <p className="text-sm text-[#a08060]">No time slots added yet.</p>
            )}
            {slots.length > 0 && (
              <>
                <div className="flex items-baseline justify-between mb-3">
                  <h2 className="text-2xl font-bold text-[#1e1a14]" style={DISPLAY}>Available Shifts</h2>
                  <p className="text-sm text-[#a08060] hidden sm:block">Choose a role that fits your schedule</p>
                </div>
                <div className="border-t border-[#e0d5c0] mb-8" />
              </>
            )}

            <div className="space-y-8">
              {slots.map(slot => {
                const slotSignups = signups[slot.id] || []
                const spotsLeft   = slot.spots != null ? slot.spots - slotSignups.length : null
                const isFull      = spotsLeft !== null && spotsLeft <= 0
                const didSignUp   = signedSlot === slot.id
                const isExpanded  = expandedSlot === slot.id

                return (
                  <div key={slot.id} className={isFull && !didSignUp ? 'opacity-50' : ''}>
                    <div className="flex items-start justify-between gap-6">
                      <div className="flex-1 min-w-0 max-w-[65%]">
                        <p className="text-lg font-bold text-[#1e1a14] mb-1" style={DISPLAY}>
                          {slot.time_label}
                        </p>
                        {slot.duration && (
                          <p className="text-sm text-[#5a4a35] leading-relaxed mb-2">{slot.duration}</p>
                        )}
                        {spotsLeft !== null && !isFull && (
                          <p className="text-sm text-[#a08060]">{spotsLeft} spot{spotsLeft !== 1 ? 's' : ''} open</p>
                        )}
                      </div>

                      <div className="flex-shrink-0 pt-1">
                        {didSignUp ? (
                          <div className="flex items-center gap-1.5 text-[#886c44]">
                            <Check size={15} /><span className="text-sm font-semibold">Signed up</span>
                          </div>
                        ) : isFull ? (
                          <span className="text-xs font-bold uppercase tracking-widest text-[#b0a090]">Filled</span>
                        ) : isExpanded ? (
                          <button onClick={() => { setExpandedSlot(null); setSlotName('') }}
                            className="text-sm font-medium text-[#a08060] hover:text-[#5a4a35] transition">Cancel</button>
                        ) : (
                          <button onClick={() => { setExpandedSlot(slot.id); setSlotName('') }}
                            className="px-5 py-2.5 bg-[#886c44] text-white rounded-sm text-sm font-semibold hover:bg-[#6d5436] transition whitespace-nowrap">
                            Sign Up
                          </button>
                        )}
                      </div>
                    </div>

                    {isExpanded && (
                      <div className="mt-3 flex gap-2 max-w-md">
                        <input type="text" value={slotName} onChange={e => setSlotName(e.target.value)}
                          onKeyDown={e => e.key === 'Enter' && handleShiftSignup(slot.id)}
                          placeholder="Your full name" autoFocus
                          className="flex-1 px-4 py-2.5 border border-[#ddd4c0] rounded-sm text-sm bg-white focus:outline-none focus:border-[#886c44]" />
                        <button onClick={() => handleShiftSignup(slot.id)} disabled={!slotName.trim()}
                          className="px-5 py-2.5 bg-[#886c44] text-white rounded-sm text-sm font-semibold hover:bg-[#6d5436] transition disabled:opacity-40">
                          Confirm
                        </button>
                      </div>
                    )}

                    <div className="border-t border-[#e8e0d0] mt-8" />
                  </div>
                )
              })}
            </div>
          </div>
        )}
       </div>
      </div>
    </div>
  )
}

// ─── Volunteer: Poll Page ──────────────────────────────────────────────────────

function PollPage({ id }) {
  const [poll, setPoll]   = useState(null)
  const [votes, setVotes] = useState([])
  const [name, setName]   = useState('')
  const [submitted, setSubmitted] = useState(false)
  const [loading, setLoading]     = useState(true)

  const fetchData = useCallback(async () => {
    const [{ data: p }, { data: v }] = await Promise.all([
      supabase.from('vol_polls').select('*').eq('id', id).single(),
      supabase.from('vol_poll_votes').select('*').eq('poll_id', id).order('created_at'),
    ])
    setPoll(p); setVotes(v || []); setLoading(false)
  }, [id])

  useEffect(() => {
    fetchData()
    const ch = supabase.channel(`poll-${id}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'vol_poll_votes', filter: `poll_id=eq.${id}` },
        p => setVotes(prev => [...prev, p.new]))
      .subscribe()
    return () => supabase.removeChannel(ch)
  }, [id, fetchData])

  const handleVote = async (option) => {
    if (!name.trim()) return
    await supabase.from('vol_poll_votes').insert({ poll_id: id, name: name.trim(), option })
    logActivity(`New vote on "${poll.question}": ${name.trim()} voted "${option}"`, 'poll_vote')
    setSubmitted(true)
  }

  if (loading) return <LoadingScreen />
  if (!poll)   return <NotFound />

  const voteCounts = {}
  votes.forEach(v => { voteCounts[v.option] = (voteCounts[v.option] || 0) + 1 })
  const total = votes.length

  return (
    <div className="min-h-screen bg-[#d9cdb8]" style={SANS}>
      <div className="max-w-3xl mx-auto px-6 py-8">
        <div className="h-3.5 bg-[#886c44] rounded-t-sm" />
        <div className="bg-[#fdfbf7] rounded-b-sm p-8 sm:p-10">
        <p className="text-sm uppercase tracking-widest text-[#886c44] font-bold mb-3">Poll</p>
        <h1 className="text-5xl font-normal mb-10 text-[#2c2418] leading-tight" style={SERIF}>{poll.question}</h1>

        {submitted ? (
          <div className="flex items-center gap-3 py-5 px-6 mb-10 bg-white rounded-sm border border-[#886c44]">
            <Check size={22} className="text-[#886c44] flex-shrink-0" />
            <p className="text-lg text-[#2c2418] font-bold">Thanks, {name}! Your vote has been recorded.</p>
          </div>
        ) : (
          <div className="mb-12 space-y-4">
            <p className="text-base text-[#2c2418] font-bold">Enter your name, then click your choice:</p>
            <input type="text" value={name} onChange={e => setName(e.target.value)} placeholder="Your name" className={`${INPUT} max-w-sm`} style={SANS} />
            <div className="space-y-3 pt-1">
              {poll.options.map((option, idx) => (
                <button key={idx} onClick={() => handleVote(option)} disabled={!name.trim()}
                  className="w-full max-w-lg p-5 text-left bg-white border-2 border-[#886c44] rounded-sm hover:border-[#886c44] hover:bg-[#f5f0e8] text-[#2c2418] text-base font-bold transition disabled:opacity-40"
                  style={SANS}>
                  <div className="flex justify-between items-center">
                    <span>{option}</span>
                    {total > 0 && voteCounts[option] && <span className="text-[#886c44] font-bold ml-4">{voteCounts[option]}</span>}
                  </div>
                </button>
              ))}
            </div>
          </div>
        )}

        {votes.length > 0 && (
          <div className="bg-white p-8 rounded-sm border border-[#886c44] max-w-lg">
            <h3 className="text-2xl font-normal text-[#2c2418] mb-1" style={SERIF}>Results</h3>
            <p className="text-sm text-[#9e8b6f] font-bold mb-6">{total} vote{total !== 1 ? 's' : ''} total</p>
            <div className="space-y-4 mb-8">
              {poll.options.map((option, idx) => {
                const c = voteCounts[option] || 0
                const pct = total > 0 ? Math.round((c / total) * 100) : 0
                return (
                  <div key={idx}>
                    <div className="flex justify-between text-base mb-1">
                      <span className="text-[#2c2418] font-bold">{option}</span>
                      <span className="text-[#886c44] font-bold">{c} ({pct}%)</span>
                    </div>
                    <div className="h-2 bg-[#f0e6d8] rounded-full">
                      <div className="h-2 bg-[#886c44] rounded-full transition-all" style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                )
              })}
            </div>
            <p className="text-sm font-bold text-[#9e8b6f] mb-3 uppercase tracking-wide">All votes</p>
            <div className="space-y-2">
              {votes.map(v => (
                <p key={v.id} className="text-base text-[#2c2418] font-normal">
                  {v.name} <span className="text-[#886c44] font-bold">— {v.option}</span>
                </p>
              ))}
            </div>
          </div>
        )}
        </div>
      </div>
    </div>
  )
}


// Short link: ?e=state-of-the-star  ->  look the slug up, then show the normal event page.
function EventBySlug({ slug }) {
  const [id, setId] = useState(undefined)
  const [formId, setFormId] = useState(null)
  useEffect(() => {
    const key = slug.toLowerCase()
    // exact match first; a link without the year (e.g. ?e=state-of-the-star) opens the newest one with a year
    supabase.from('vol_events').select('id').eq('slug', key).maybeSingle().then(async ({ data }) => {
      if (data?.id) return setId(data.id)
      const { data: rows } = await supabase.from('vol_events').select('id,slug').like('slug', key + '-____').order('slug', { ascending: false }).limit(1)
      if (rows?.[0]?.id) return setId(rows[0].id)
      // not an event: a form can have a short address too (nsh_forms.slug)
      const { data: form } = await supabase.from('nsh_forms').select('id').ilike('slug', key).maybeSingle()
      if (form?.id) setFormId(form.id)
      setId(null)
    })
  }, [slug])
  if (id === undefined) return <LoadingScreen />
  if (formId) return <FormPage id={formId} />
  if (!id) return <NotFound />
  return <EventPage id={id} />
}

// ─── Router ────────────────────────────────────────────────────────────────────

export default function App() {
  const params = new URLSearchParams(window.location.search)
  const view = params.get('view')
  const rawId = params.get('id')
  const id   = rawId?.includes('__') ? rawId.split('__').pop() : rawId

  // Clean links: /state-of-the-star-2026 (the 404.html hop puts the path back in the address bar)
  let pathSlug = window.location.pathname
  if (pathSlug.startsWith(import.meta.env.BASE_URL)) pathSlug = pathSlug.slice(import.meta.env.BASE_URL.length)
  pathSlug = pathSlug.replace(/^\/+|\/+$/g, '')
  const eventSlug = params.get('e') || (/^[a-z0-9][a-z0-9-]*$/i.test(pathSlug) && pathSlug !== 'index.html' ? pathSlug : null)
  if (eventSlug && !view) return <EventBySlug slug={eventSlug} />
  if (view === 'event' && id) return <EventPage id={id} />
  if (view === 'poll'  && id) return <PollPage id={id} />
  if (view === 'form'  && id) return <FormPage id={id} />
  return (
    <AdminGate>
      <Suspense fallback={<LoadingScreen />}>
        <AdminDashboard />
      </Suspense>
    </AdminGate>
  )
}
