import { useEffect, useRef, useState, type SubmitEvent } from "react"
import {
  Camera,
  Check,
  ChevronRight,
  ImageUp,
  LoaderCircle,
  MapPin,
  RefreshCw,
  RotateCcw,
  Upload,
  Users,
} from "lucide-react"
import {
  days,
  diets,
  imageLimit,
  meals,
  money,
  paise,
  profileSchema,
  uploaderReward,
  type Address,
  type CampusCollege,
  type CampusMenu,
  type CampusPublishResponse,
  type FavoriteDish,
  type MessMeal,
  type Profile,
  type Status,
} from "../shared/model.js"
import { splitDishes } from "../shared/planner.js"
import { api, message } from "./api.js"
import type { Save } from "./store.js"
import { ErrorText, Modal } from "./ui.js"

interface SettingsProps {
  profile: Profile
  save: Save
  close: () => void
  reset: () => void
}

function parseFavorites(raw: string): FavoriteDish[] | undefined {
  const lines = raw
    .split(/\n/)
    .map((l) => l.trim())
    .filter(Boolean)
  const result: FavoriteDish[] = []
  for (const line of lines) {
    const match = /^(.*?)\s*(?:—|–|\||:|\s-\s)\s*(.+)$/.exec(line)
    const restaurant = match?.[1]?.trim()
    const dish = match?.[2]?.trim()
    if (!restaurant || !dish) return undefined
    result.push({ restaurant, dish })
  }
  return result
}

export function Preferences({ profile, save, close, reset }: SettingsProps) {
  const [error, setError] = useState("")
  const [confirm, setConfirm] = useState(false)
  async function submit(e: SubmitEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = new FormData(e.currentTarget)
    const field = (name: string) => String(form.get(name) ?? "")
    const favoriteDishes = parseFavorites(field("favoriteDishes"))
    if (!favoriteDishes)
      return setError("Enter each favorite dish as Restaurant — Dish, one per line.")
    const parsed = profileSchema.safeParse({
      ...Object.fromEntries(form),
      pack: profile.pack,
      budget: paise(field("budget")),
      prior: paise(field("prior")),
      buffer: paise(field("buffer")),
      target: paise(field("target") || "0"),
      dislikes: splitDishes(field("dislikes")),
      favoriteDishes,
      blocked: splitDishes(field("blocked")),
    })
    if (!parsed.success)
      return setError(
        "Fill in your name and location. Use non-negative amounts up to ₹10,00,000 with at most two decimals.",
      )
    try {
      await save({ type: "profile", profile: parsed.data })
      close()
    } catch (err) {
      setError(message(err))
    }
  }
  async function resetDemo() {
    try {
      await save({ type: "reset" })
      reset()
    } catch (err) {
      setError(message(err))
    }
  }
  return (
    <Modal title="Preferences" close={close}>
      <form onSubmit={submit} className="stack">
        <div className="fields">
          <label>
            First name
            <input required name="name" defaultValue={profile.name} maxLength={48} />
          </label>
          <label>
            Campus location
            <input name="location" defaultValue={profile.location} maxLength={120} required />
          </label>
          {(
            [
              ["budget", "Monthly budget"],
              ["prior", "Prior spending"],
              ["target", "Preferred meal price"],
              ["buffer", "Estimated fees per meal"],
            ] as const
          ).map(([id, label]) => (
            <label key={id}>
              {label} (₹)
              <input
                name={id}
                inputMode="decimal"
                defaultValue={profile[id] / 100}
                required={id !== "target"}
              />
            </label>
          ))}
        </div>
        <small>
          Prior spending excludes meals logged here. Set the preferred price to zero for no
          preference.
        </small>
        <label>
          Diet
          <select name="diet" defaultValue={profile.diet}>
            {diets.map((d) => (
              <option key={d}>{d}</option>
            ))}
          </select>
        </label>
        <label>
          Disliked dishes
          <textarea name="dislikes" rows={2} defaultValue={profile.dislikes.join(", ")} />
          <small>Separate each dish with a comma.</small>
        </label>
        <label>
          Favorite dishes
          <textarea
            name="favoriteDishes"
            rows={2}
            defaultValue={profile.favoriteDishes
              .map((f) => f.restaurant + " — " + f.dish)
              .join("\n")}
          />
          <small>One per line: The Garden of Spice — Babycorn Chilli</small>
        </label>
        <label>
          Blocked restaurants
          <textarea name="blocked" rows={2} defaultValue={profile.blocked.join(", ")} />
          <small>Separate each restaurant with a comma.</small>
        </label>
        <ErrorText text={error} />
        <button className="primary">Save preferences</button>
        {confirm ? (
          <div className="notice stack">
            Restore the sample timetable and profile and erase this browser’s history? This cannot
            cancel any orders.
            <button type="button" className="danger" onClick={resetDemo}>
              Reset demo data
            </button>
          </div>
        ) : (
          <button type="button" className="plain" onClick={() => setConfirm(true)}>
            <RotateCcw size={16} />
            Reset demo
          </button>
        )}
      </form>
    </Modal>
  )
}

export function Addresses({ close, change }: { close: () => void; change: (s: Status) => void }) {
  const [result, setResult] = useState<{ addresses: Address[]; more: boolean }>()
  const [page, setPage] = useState(1)
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)
  const [version, setVersion] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    setResult(undefined)
    setError("")
    api<{ addresses: Address[]; more: boolean }>("swiggy/addresses", { page }, controller.signal)
      .then((value) => {
        if (!controller.signal.aborted) setResult(value)
      })
      .catch((err) => {
        if (!controller.signal.aborted) setError(message(err))
      })
    return () => controller.abort()
  }, [page, version])
  async function choose(id: string) {
    setBusy(true)
    try {
      change(await api<Status>("swiggy/address", { id }))
      close()
    } catch (err) {
      setError(message(err))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal title="Choose a delivery address" close={close} busy={busy}>
      <div className="stack">
        <p>Confirm your saved Swiggy address to see nearby meals.</p>
        {!error && !result && <p role="status">Fetching addresses…</p>}
        {result?.addresses.map((a) => (
          <button disabled={busy} key={a.id} className="address" onClick={() => choose(a.id)}>
            <MapPin />
            <span>
              <strong>{a.addressCategory ?? "Saved address"}</strong>
              {a.addressLine}
            </span>
            <ChevronRight />
          </button>
        ))}
        {result && !result.addresses.length && (
          <p>Add a delivery address in Swiggy, then refresh.</p>
        )}
        <ErrorText text={error} />
        <div className="row">
          {page > 1 && <button onClick={() => setPage(page - 1)}>Previous</button>}
          {result?.more && <button onClick={() => setPage(page + 1)}>Next</button>}
          <button className="plain" onClick={() => setVersion(version + 1)}>
            Refresh
          </button>
        </div>
      </div>
    </Modal>
  )
}

const campusStorageKey = "mess-sync.campus"
const otherOption = "__other__"

function loadCampusSelection(): { college: string; hostel: string } | undefined {
  try {
    const raw = localStorage.getItem(campusStorageKey)
    if (!raw) return
    const parsed: unknown = JSON.parse(raw)
    if (typeof parsed !== "object" || parsed === null) return
    const record = parsed as Record<string, unknown>
    if (typeof record.college !== "string" || typeof record.hostel !== "string") return
    const college = record.college.trim()
    const hostel = record.hostel.trim()
    if (!college || !hostel) return
    return { college, hostel }
  } catch {
    return
  }
}

function saveCampusSelection(college: string, hostel: string) {
  try {
    localStorage.setItem(campusStorageKey, JSON.stringify({ college, hostel }))
  } catch {}
}

function relativeTime(ms: number) {
  const diff = Math.max(0, Math.floor((Date.now() - ms) / 1000))
  if (diff < 60) return "just now"
  const mins = Math.floor(diff / 60)
  if (mins < 60) return mins + " min ago"
  const hrs = Math.floor(mins / 60)
  if (hrs < 24) return hrs + " hr ago"
  return Math.floor(hrs / 24) + " d ago"
}

const toRows = (entries: MessMeal[]) =>
  days.flatMap((day) =>
    meals.map((meal) => {
      const found = entries.find((m) => m.day === day && m.meal === meal)
      return {
        day,
        meal,
        text: found?.dishes.join(", ") ?? "",
        review: found?.needs_review ?? false,
      }
    }),
  )

export function Timetable({
  menu,
  uploader,
  save,
  done,
  vision,
}: {
  menu: MessMeal[]
  uploader: string
  save: Save
  done: (notice?: string) => void
  vision: boolean
}) {
  const [rows, setRows] = useState(() => toRows(menu))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [extracted, setExtracted] = useState(false)
  const [preview, setPreview] = useState("")
  const [colleges, setColleges] = useState<CampusCollege[]>([])
  const [campusLoading, setCampusLoading] = useState(true)
  const [collegeMode, setCollegeMode] = useState("")
  const [hostelMode, setHostelMode] = useState("")
  const [customCollege, setCustomCollege] = useState("")
  const [customHostel, setCustomHostel] = useState("")
  const [share, setShare] = useState(true)
  const [syncBusy, setSyncBusy] = useState(false)
  const [syncError, setSyncError] = useState("")
  const [syncedMeta, setSyncedMeta] = useState<{
    hostel: string
    uploadedBy: string
    uploadedAt: number
  }>()
  const controller = useRef<AbortController | null>(null)
  const syncController = useRef<AbortController | null>(null)

  useEffect(() => {
    const abort = new AbortController()
    api<{ colleges: CampusCollege[] }>("campus", undefined, abort.signal)
      .then((data) => {
        if (abort.signal.aborted) return
        setColleges(data.colleges)
        const saved = loadCampusSelection()
        if (!saved) return
        const foundCollege = data.colleges.find((c) => c.college === saved.college)
        if (foundCollege) {
          setCollegeMode(foundCollege.college)
          const foundHostel = foundCollege.hostels.find((h) => h.hostel === saved.hostel)
          if (foundHostel) {
            setHostelMode(foundHostel.hostel)
          } else {
            setHostelMode(otherOption)
            setCustomHostel(saved.hostel)
          }
        } else {
          setCollegeMode(otherOption)
          setCustomCollege(saved.college)
          setCustomHostel(saved.hostel)
        }
      })
      .catch((err) => {
        if (!abort.signal.aborted) setSyncError(message(err))
      })
      .finally(() => {
        if (!abort.signal.aborted) setCampusLoading(false)
      })
    return () => {
      abort.abort()
      controller.current?.abort()
      syncController.current?.abort()
    }
  }, [])
  useEffect(
    () => () => {
      if (preview) URL.revokeObjectURL(preview)
    },
    [preview],
  )

  const selectedCollege = colleges.find((c) => c.college === collegeMode)
  const activeCollege = collegeMode === otherOption ? customCollege.trim() : collegeMode
  const activeHostel =
    collegeMode === otherOption || hostelMode === otherOption ? customHostel.trim() : hostelMode
  const selectedHostel =
    collegeMode !== otherOption && hostelMode !== otherOption
      ? selectedCollege?.hostels.find((h) => h.hostel === hostelMode)
      : undefined
  const canShare = !!activeCollege && !!activeHostel

  function clearGrid() {
    if (extracted) return
    setRows(toRows([]))
    setError("")
  }

  useEffect(() => {
    if (canShare) saveCampusSelection(activeCollege, activeHostel)
  }, [canShare, activeCollege, activeHostel])

  async function syncHostelMenu(college: string, hostel: string) {
    syncController.current?.abort()
    const nextController = new AbortController()
    syncController.current = nextController
    setSyncBusy(true)
    setSyncError("")
    setSyncedMeta(undefined)
    try {
      const data = await api<CampusMenu>(
        "campus/menu?" + new URLSearchParams({ college, hostel }).toString(),
        undefined,
        nextController.signal,
      )
      if (nextController.signal.aborted) return
      setRows(toRows(data.menu))
      setExtracted(false)
      setError("")
      setSyncedMeta({
        hostel: data.hostel,
        uploadedBy: data.uploadedBy,
        uploadedAt: data.uploadedAt,
      })
    } catch (err) {
      if (!nextController.signal.aborted) setSyncError(message(err))
    } finally {
      if (!nextController.signal.aborted) setSyncBusy(false)
    }
  }

  async function upload(file: File) {
    setError("")
    if (!["image/jpeg", "image/png"].includes(file.type) || file.size > imageLimit || !file.size)
      return setError("Choose a JPG or PNG up to 8 MB.")
    setPreview(URL.createObjectURL(file))
    setExtracted(false)
    if (!vision)
      return setError(
        "Set GEMINI_API_KEY on the server for automatic extraction. Your entries are unchanged. Use the photo as a reference to edit them below.",
      )
    setBusy(true)
    controller.current = new AbortController()
    try {
      const data = await api<{ menu: MessMeal[] }>("menu/extract", file, controller.current.signal)
      setRows(toRows(data.menu))
      setExtracted(true)
    } catch (err) {
      setError(message(err))
    } finally {
      setBusy(false)
    }
  }

  async function commit() {
    const next = rows.map((row) => ({
      day: row.day,
      meal: row.meal,
      dishes: splitDishes(row.text),
      needs_review: row.review,
    }))
    if (next.some((row) => row.needs_review))
      return setError("Check all highlighted entries and mark them reviewed.")
    const filtered = next.filter((r) => r.dishes.length)
    if (!filtered.length) return setError("Enter at least one meal to build a plan.")
    setBusy(true)
    setError("")
    try {
      await save({ type: "menu", menu: filtered })
    } catch (err) {
      setError(message(err))
      setBusy(false)
      return
    }
    if (canShare && share) {
      try {
        const res = await api<CampusPublishResponse>("campus/menu", {
          college: activeCollege,
          hostel: activeHostel,
          menu: filtered,
          uploadedBy: uploader,
        })
        done(
          res.reward
            ? "You're the first uploader this month for " +
                activeHostel +
                "! " +
                money(res.reward.amount) +
                " Swiggy Money added (demo, pending verification)."
            : undefined,
        )
      } catch (err) {
        setError("Saved locally, but sharing failed: " + message(err))
      } finally {
        setBusy(false)
      }
      return
    }
    setBusy(false)
    done()
  }

  const flagged = rows.filter((r) => r.review).length
  return (
    <section className="stack menu-page">
      <div className="page-head between">
        <div>
          <h1>Mess menu</h1>
          <p>Review your weekly timetable. Separate dishes with commas.</p>
        </div>
        <div className="row wrap">
          {canShare && (
            <label className="check">
              <input
                type="checkbox"
                checked={share}
                disabled={busy}
                onChange={(e) => setShare(e.target.checked)}
              />
              Share this timetable with {activeHostel}
            </label>
          )}
          <button className="primary" disabled={busy || !!flagged} onClick={commit}>
            <Check size={18} />
            Save &amp; plan
          </button>
        </div>
      </div>
      <div className="panel sync stack">
        <div className="between wrap">
          <div className="row">
            <span className="round">
              <Users />
            </span>
            <div>
              <h3>Sync from your hostel</h3>
              <p>
                Pick your hostel to auto-fill a shared menu, or share yours for{" "}
                {money(uploaderReward)}.
              </p>
            </div>
          </div>
          {selectedHostel?.hasMenu && (
            <button
              type="button"
              disabled={busy || syncBusy}
              onClick={() => void syncHostelMenu(activeCollege, activeHostel)}
            >
              <RefreshCw size={16} className={syncBusy ? "spin" : undefined} />
              Sync menu
            </button>
          )}
        </div>
        <div className="fields">
          <label>
            College
            <select
              disabled={campusLoading || busy}
              value={collegeMode}
              onChange={(e) => {
                const next = e.target.value
                syncController.current?.abort()
                setSyncBusy(false)
                setCollegeMode(next)
                setHostelMode("")
                setCustomCollege("")
                setCustomHostel("")
                setSyncedMeta(undefined)
                setSyncError("")
                setShare(true)
                if (next === otherOption) clearGrid()
              }}
            >
              <option value="">{campusLoading ? "Loading colleges…" : "Select college"}</option>
              {colleges.map((c) => (
                <option key={c.college} value={c.college}>
                  {c.college}
                </option>
              ))}
              <option value={otherOption}>Other…</option>
            </select>
          </label>
          {collegeMode !== otherOption && (
            <label>
              Hostel
              <select
                disabled={!collegeMode || busy}
                value={hostelMode}
                onChange={(e) => {
                  const next = e.target.value
                  syncController.current?.abort()
                  setSyncBusy(false)
                  setHostelMode(next)
                  setCustomHostel("")
                  setSyncedMeta(undefined)
                  setSyncError("")
                  setShare(true)
                  if (next && next !== otherOption) {
                    const info = selectedCollege?.hostels.find((h) => h.hostel === next)
                    if (info?.hasMenu) void syncHostelMenu(collegeMode, next)
                    else clearGrid()
                  } else if (next === otherOption) {
                    clearGrid()
                  }
                }}
              >
                <option value="">Select hostel</option>
                {selectedCollege?.hostels.map((h) => (
                  <option key={h.hostel} value={h.hostel}>
                    {h.hostel}
                    {h.hasMenu ? " (shared)" : ""}
                  </option>
                ))}
                <option value={otherOption}>Other…</option>
              </select>
            </label>
          )}
        </div>
        {(collegeMode === otherOption || hostelMode === otherOption) && (
          <div className="fields">
            {collegeMode === otherOption && (
              <label>
                College name
                <input
                  value={customCollege}
                  maxLength={120}
                  placeholder="Enter college name"
                  disabled={busy}
                  onChange={(e) => {
                    setCustomCollege(e.target.value)
                    setSyncedMeta(undefined)
                    setShare(true)
                  }}
                />
              </label>
            )}
            <label>
              Hostel name
              <input
                value={customHostel}
                maxLength={120}
                placeholder="Enter hostel name"
                disabled={busy}
                onChange={(e) => {
                  setCustomHostel(e.target.value)
                  setSyncedMeta(undefined)
                  setShare(true)
                }}
              />
            </label>
          </div>
        )}
        {syncBusy && <p role="status">Syncing menu…</p>}
        {syncedMeta && (
          <p role="status" className="notice">
            Synced from {syncedMeta.hostel} · shared by {syncedMeta.uploadedBy} ·{" "}
            {relativeTime(syncedMeta.uploadedAt)}
          </p>
        )}
        {!syncBusy && !syncedMeta && canShare && !selectedHostel?.hasMenu && (
          <p>No menu yet. Be the first to upload and earn {money(uploaderReward)} Swiggy Money.</p>
        )}
        <ErrorText text={syncError} />
      </div>
      <div className="upload between">
        <div className="row">
          <span className="round">
            <Camera />
          </span>
          <div>
            <h3>Scan a timetable</h3>
            <p>
              {vision
                ? "Gemini reads the photo once. Review the result before saving."
                : "Add a Gemini API key on the server for scanning, or enter meals below."}
            </p>
            <small>JPG or PNG · Up to 8 MB</small>
          </div>
        </div>
        <label className="button">
          {busy ? <LoaderCircle className="spin" /> : <Upload size={18} />}{" "}
          {busy ? "Reading…" : "Upload timetable"}
          <input
            className="visually-hidden"
            type="file"
            aria-label="Upload timetable"
            accept="image/jpeg,image/png"
            disabled={busy}
            onChange={(e) => {
              const file = e.target.files?.[0]
              e.target.value = ""
              if (file) void upload(file)
            }}
          />
        </label>
      </div>
      <ErrorText text={error} />
      {preview && (
        <details open={!extracted}>
          <summary>
            <ImageUp size={18} /> Photo reference
          </summary>
          <img className="reference" src={preview} alt="Uploaded timetable" />
        </details>
      )}
      {extracted && (
        <p role="status" className="notice">
          {flagged
            ? flagged + " entries need review. Edit the text or confirm it with the checkmark."
            : "Review the extracted menu before saving."}
        </p>
      )}
      <div className="grid-menu panel">
        <strong>Day</strong>
        {meals.map((m) => (
          <strong key={m}>{m}</strong>
        ))}
        {days.map((day) => (
          <div className="menu-day" key={day}>
            <strong>{day}</strong>
            {rows.map(
              (r, i) =>
                r.day === day && (
                  <label key={r.meal} className={r.review ? "review" : ""}>
                    <span>{r.meal}</span>
                    <textarea
                      aria-label={day + " " + r.meal}
                      rows={2}
                      disabled={busy}
                      value={r.text}
                      onChange={(e) =>
                        setRows(rows.with(i, { ...r, text: e.target.value, review: false }))
                      }
                    />
                    {r.review && (
                      <button
                        title="Mark reviewed"
                        onClick={() => setRows(rows.with(i, { ...r, review: false }))}
                      >
                        <Check size={14} />
                        Review
                      </button>
                    )}
                  </label>
                ),
            )}
          </div>
        ))}
      </div>
      <div className="between">
        <p>Leave a meal blank if it isn’t served.</p>
        <button className="primary" disabled={busy || !!flagged} onClick={commit}>
          Save &amp; plan
        </button>
      </div>
    </section>
  )
}
