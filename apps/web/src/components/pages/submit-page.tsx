import * as React from "react"
import { Link, useNavigate } from "react-router-dom"
import {
  AlertCircle,
  ArrowLeft,
  ChevronDown,
  Upload,
  X,
  FileAudio,
  ImageIcon,
  Check,
  Loader2,
} from "lucide-react"

import { Button } from "@workspace/ui/components/button"
import { Input } from "@workspace/ui/components/input"
import { cn } from "@workspace/ui/lib/utils"
import { SignInDialog } from "@/components/auth/sign-in-dialog"
import { ImageCropper } from "@/components/profile/image-cropper"
import { toCoverFile } from "@/lib/cover-file"
import { formatBytes } from "@/lib/format"
import {
  isMp3,
  isValidYear,
  MIN_YEAR,
  uploadName,
} from "@/lib/submission-fields"
import { useAuth } from "@/hooks/useAuth"
import { supabase } from "@/lib/supabase"
import { ModalSheet } from "@/components/common/modal-sheet"
import { PageTitle } from "@/components/common/page-title"
import { relativeTime } from "@/lib/relative-time"
import { usePlayer } from "@/hooks/usePlayer"
import {
  fetchMyLyricsSubmissions,
  type MyLyricsSubmission,
} from "@/lib/song-lyrics"

/** Suggestions for the genre field; anything else can still be typed. */
const GENRE_OPTIONS = [
  "Escutista",
  "Religiosa",
  "Hino",
  "Pop",
  "Rock",
  "Música popular portuguesa",
  "Hip-hop",
]

interface MySubmission {
  id: string
  title: string
  artist: string
  status: string
  created_at: string
  reject_reason?: string | null
}

interface MySubmissionsState {
  rows: MySubmission[] | null
  lyrics: MyLyricsSubmission[]
  refresh: () => void
}

/** The signed-in user's latest submissions and what happened to them. */
function useMySubmissions(userId: string | null): MySubmissionsState {
  const [rows, setRows] = React.useState<MySubmission[] | null>(null)
  const [lyrics, setLyrics] = React.useState<MyLyricsSubmission[]>([])
  const [attempt, setAttempt] = React.useState(0)
  React.useEffect(() => {
    if (!userId || !supabase) return
    let cancelled = false
    const client = supabase
    void fetchMyLyricsSubmissions(userId).then((next) => {
      if (!cancelled) setLyrics(next)
    })
    void (async () => {
      const query = (columns: string) =>
        client
          .from("song_submissions")
          .select(columns)
          .eq("user_id", userId)
          .order("created_at", { ascending: false })
          .limit(10)
      let { data, error } = await query(
        "id, title, artist, status, created_at, reject_reason"
      )
      // Before migration 0044 there's no reject_reason column.
      if (error) ({ data, error } = await query("id, title, artist, status, created_at"))
      if (cancelled || error) return
      setRows((data ?? []) as unknown as MySubmission[])
    })()
    return () => {
      cancelled = true
    }
  }, [userId, attempt])
  const refresh = React.useCallback(() => setAttempt((n) => n + 1), [])
  return { rows, lyrics, refresh }
}

const STATUS_LABEL: Record<string, { text: string; className: string }> = {
  pending: { text: "Em revisão", className: "bg-muted text-foreground" },
  processing: { text: "A ser aprovada", className: "bg-muted text-foreground" },
  approved: { text: "Aprovada", className: "bg-success/15 text-success" },
  rejected: {
    text: "Rejeitada",
    className: "bg-destructive/10 text-destructive",
  },
}

type SubmissionItem =
  | { kind: "song"; row: MySubmission }
  | { kind: "lyrics"; row: MyLyricsSubmission }

function MySubmissionsList({ state }: { state: MySubmissionsState }) {
  const { songs } = usePlayer()
  const byId = React.useMemo(
    () => new Map(songs.map((song) => [song.id, song])),
    [songs]
  )
  const items: SubmissionItem[] = [
    ...(state.rows ?? []).map((row) => ({ kind: "song" as const, row })),
    // A song that left the catalogue has nothing to name it by.
    ...state.lyrics
      .filter((row) => byId.has(row.songId))
      .map((row) => ({ kind: "lyrics" as const, row })),
  ].sort((a, b) => time(b) - time(a))
  if (items.length === 0) return null
  return (
    <section className="mt-12 flex flex-col gap-3">
      <h2 className="text-foreground text-lg font-semibold tracking-tight">
        As tuas submissões
      </h2>
      <ul className="border-border divide-border divide-y rounded-lg border">
        {items.map((item) => {
          const row = item.row
          const status = STATUS_LABEL[row.status] ?? STATUS_LABEL.pending!
          const song = item.kind === "lyrics" ? byId.get(item.row.songId) : null
          const title = item.kind === "song" ? item.row.title : song?.title
          const artist = item.kind === "song" ? item.row.artist : song?.artist
          const created =
            item.kind === "song" ? item.row.created_at : item.row.createdAt
          const what =
            item.kind === "lyrics"
              ? item.row.synced
                ? "Letra sincronizada"
                : "Letra"
              : null
          return (
            <li
              key={`${item.kind}-${row.id}`}
              className="flex flex-col gap-1 px-4 py-3"
            >
              <div className="flex items-center justify-between gap-3">
                <span className="min-w-0">
                  <span className="text-foreground block truncate text-sm font-medium">
                    {title}
                  </span>
                  <span className="text-muted-foreground block truncate text-xs">
                    {[what, artist, relativeTime(created)]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                </span>
                <span
                  className={cn(
                    "shrink-0 rounded-full px-2.5 py-0.5 text-xs font-medium",
                    status.className
                  )}
                >
                  {status.text}
                </span>
              </div>
              {item.kind === "song" &&
              item.row.status === "rejected" &&
              item.row.reject_reason ? (
                <p className="text-muted-foreground text-xs">
                  Motivo: {item.row.reject_reason}
                </p>
              ) : null}
            </li>
          )
        })}
      </ul>
    </section>
  )
}

function time(item: SubmissionItem): number {
  return Date.parse(
    item.kind === "song" ? item.row.created_at : item.row.createdAt
  )
}

/**
 * Audio tags, link-preview crawlers and lock screens only reliably handle
 * JPEG and PNG covers. Anything else (AVIF, WebP, HEIC…) is re-encoded to
 * JPEG here, where the browser can still decode it.
 */
async function normalizeCover(file: File): Promise<File> {
  if (file.type === "image/jpeg" || file.type === "image/png") return file
  const bitmap = await createImageBitmap(file)
  try {
    const canvas = document.createElement("canvas")
    canvas.width = bitmap.width
    canvas.height = bitmap.height
    const context = canvas.getContext("2d")
    if (!context) throw new Error("canvas unavailable")
    context.fillStyle = "#fff"
    context.fillRect(0, 0, canvas.width, canvas.height)
    context.drawImage(bitmap, 0, 0)
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/jpeg", 0.92)
    )
    if (!blob) throw new Error("cover encode failed")
    return new File([blob], file.name.replace(/\.[^.]+$/, "") + ".jpg", {
      type: "image/jpeg",
    })
  } finally {
    bitmap.close()
  }
}

type FieldErrors = Partial<
  Record<"title" | "artist" | "audio" | "cover" | "year", string>
>

function FieldError({ id, message }: { id: string; message?: string }) {
  if (!message) return null
  return (
    <p id={id} className="text-destructive text-xs">
      {message}
    </p>
  )
}

/** Keeps the phone screen on during an upload; best effort. */
async function requestWakeLock(): Promise<WakeLockSentinel | null> {
  try {
    return (await navigator.wakeLock?.request("screen")) ?? null
  } catch {
    return null
  }
}

export function SubmitPage() {
  const navigate = useNavigate()
  const { session } = useAuth()
  const [signInOpen, setSignInOpen] = React.useState(false)
  const signedIn = Boolean(session?.user.id)
  
  const [title, setTitle] = React.useState("")
  const [artist, setArtist] = React.useState("")
  const [album, setAlbum] = React.useState("")
  const [year, setYear] = React.useState("")
  const [genre, setGenre] = React.useState("")
  
  const [audioFile, setAudioFile] = React.useState<File | null>(null)
  const [coverFile, setCoverFile] = React.useState<File | null>(null)
  // Picked image waiting to be positioned in the square cover frame.
  const [coverToCrop, setCoverToCrop] = React.useState<File | null>(null)
  
  const [isSubmitting, setIsSubmitting] = React.useState(false)
  // Which upload step is running, shown on the button: uploads over
  // mobile data take a while and a bare "A enviar…" looked frozen.
  const [step, setStep] = React.useState<string | null>(null)
  const [fieldErrors, setFieldErrors] = React.useState<FieldErrors>({})

  const [feedback, setFeedback] = React.useState<{isSuccess: boolean, title: string, message: string} | null>(null)

  // The last file picked: checking an earlier one may finish after it.
  const pickedAudioRef = React.useRef<File | null>(null)

  // Files already uploaded in an earlier attempt, so "Tentar de novo"
  // after a failure doesn't send a 10 MB MP3 again. Keyed by the file
  // object itself: picking another file starts over.
  const uploadedRef = React.useRef<{
    audio?: { file: File; path: string }
    cover?: { file: File; path: string }
  }>({})

  const mySubmissions = useMySubmissions(session?.user.id ?? null)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!session?.user.id) return
    const missing: FieldErrors = {
      title: title.trim() ? undefined : "Falta o título.",
      artist: artist.trim() ? undefined : "Falta o artista.",
      // Keeps the reason a picked file was refused.
      audio: audioFile
        ? undefined
        : (fieldErrors.audio ?? "Escolhe o ficheiro de áudio."),
      cover: coverFile ? undefined : "Escolhe uma capa.",
      year: isValidYear(year)
        ? undefined
        : `Escreve um ano entre ${MIN_YEAR} e ${new Date().getFullYear()}.`,
    }
    setFieldErrors(missing)
    const firstInvalid = (
      ["audio", "cover", "title", "artist", "year"] as const
    ).find((field) => missing[field])
    if (firstInvalid || !audioFile || !coverFile) {
      const focusId =
        firstInvalid === "audio"
          ? "audio-pick"
          : firstInvalid === "cover"
            ? "cover-pick"
            : firstInvalid
      const field = focusId ? document.getElementById(focusId) : null
      // The year is in "Mais detalhes", which may be closed.
      const details = field?.closest("details")
      if (details) details.open = true
      field?.focus()
      return
    }

    setIsSubmitting(true)
    const wakeLock = await requestWakeLock()

    // Which step failed, for the error: "a capa não foi enviada".
    let failedStep = "a música"
    try {
      const safeName = uploadName(artist, title)
      const done = uploadedRef.current

      // 1. Upload audio (unless this file already went up)
      let audioPath = done.audio?.file === audioFile ? done.audio.path : null
      if (!audioPath) {
        failedStep = "o áudio"
        setStep(`A enviar áudio (${formatBytes(audioFile.size)})… 1/3`)
        const audioExt = audioFile.name.split('.').pop()
        const path = `${session.user.id}/${Date.now()}_${safeName}.${audioExt}`
        const { error: audioError } = await supabase!.storage
          .from("submissions")
          .upload(path, audioFile)
        if (audioError) throw audioError
        audioPath = path
        done.audio = { file: audioFile, path }
      }

      // 2. Upload cover
      let coverPath = done.cover?.file === coverFile ? done.cover.path : null
      if (!coverPath) {
        failedStep = "a capa"
        setStep("A enviar capa… 2/3")
        const cover = await normalizeCover(coverFile)
        const coverExt = cover.name.split('.').pop()
        const path = `${session.user.id}/${Date.now()}_${safeName}_cover.${coverExt}`
        const { error: coverError } = await supabase!.storage
          .from("submissions")
          .upload(path, cover)
        if (coverError) throw coverError
        coverPath = path
        done.cover = { file: coverFile, path }
      }

      // 3. Insert into song_submissions
      failedStep = "o pedido"
      setStep("A guardar… 3/3")
      const { error: dbError } = await supabase!.from("song_submissions").insert({
        user_id: session.user.id,
        title,
        artist,
        album: album || null,
        year: year || null,
        genre: genre || null,
        audio_path: audioPath,
        thumbnail_path: coverPath,
      })

      if (dbError) throw dbError

      uploadedRef.current = {}
      mySubmissions.refresh()
      setFeedback({ isSuccess: true, title: "Música enviada", message: "Um administrador vai ouvi-la. Vês o estado em \"As tuas submissões\", mais abaixo." })
    } catch (err) {
      console.error(err)
      const offline = typeof navigator !== "undefined" && !navigator.onLine
      setFeedback({
        isSuccess: false,
        title: `Não foi possível enviar ${failedStep}`,
        message: offline
          ? "Estás sem rede. Liga-te e tenta de novo: o que já foi enviado não volta a ser enviado."
          : "Tenta de novo: o que já foi enviado não volta a ser enviado.",
      })
    } finally {
      setIsSubmitting(false)
      setStep(null)
      void wakeLock?.release().catch(() => undefined)
    }
  }

  return (
    <div className="flex w-full flex-col p-4 pb-32 sm:p-6 md:p-8">
      <div className="mx-auto w-full max-w-2xl">
        <div className="mb-8 flex items-center justify-between">
          <div>
            <div className="flex items-center gap-2">
              <Button
                asChild
                variant="ghost"
                size="icon-sm"
                className="text-muted-foreground hover:text-foreground touch-target -ml-2"
                aria-label="Voltar"
              >
                <Link to="/">
                  <ArrowLeft />
                </Link>
              </Button>
              <PageTitle>Submeter música</PageTitle>
            </div>
            <p className="mt-2 text-sm text-muted-foreground">
              Adiciona uma nova música à plataforma. A música será analisada por um administrador antes de ficar disponível.
            </p>
          </div>
        </div>

        {!signedIn ? (
          <div className="border-border bg-card mb-6 flex items-center justify-between gap-4 rounded-xl border px-4 py-3">
            <p className="text-muted-foreground text-sm text-pretty">
              Precisas de ter sessão iniciada para submeter músicas.
            </p>
            <Button type="button" size="sm" onClick={() => setSignInOpen(true)}>
              Iniciar sessão
            </Button>
          </div>
        ) : null}

        <form onSubmit={handleSubmit} noValidate className="space-y-6">
          <fieldset disabled={!signedIn} className="space-y-6 disabled:opacity-60">
          <div className="space-y-4">
            <div className="flex flex-col gap-2">
              <label htmlFor="audio-pick" className="text-sm font-medium">Ficheiro de áudio (.mp3) *</label>
              <div className="flex flex-col sm:flex-row sm:items-center gap-4">
                <Button
                  id="audio-pick"
                  type="button"
                  variant="outline"
                  onClick={() => document.getElementById('audio-upload')?.click()}
                  aria-invalid={Boolean(fieldErrors.audio)}
                  aria-describedby={fieldErrors.audio ? "audio-error" : undefined}
                  className="w-full sm:w-auto shrink-0"
                >
                  <FileAudio className="mr-2 size-4" />
                  {audioFile ? "Alterar áudio" : "Selecionar áudio"}
                </Button>
                <input
                  id="audio-upload"
                  type="file"
                  accept=".mp3,audio/mpeg"
                  className="hidden"
                  onChange={async (e) => {
                    const file = e.target.files?.[0]
                    e.target.value = ""
                    if (!file) return
                    pickedAudioRef.current = file
                    // Nothing to submit until the new file is checked.
                    setAudioFile(null)
                    const valid = await isMp3(file)
                    if (pickedAudioRef.current !== file) return
                    setAudioFile(valid ? file : null)
                    setFieldErrors((errors) => ({
                      ...errors,
                      audio: valid
                        ? undefined
                        : `"${file.name}" não é um MP3. Escolhe outro ficheiro.`,
                    }))
                  }}
                />
                {audioFile && (
                  <div className="flex min-w-0 flex-1 items-center justify-between rounded-md bg-muted/50 px-3 py-2 text-sm">
                    <span className="truncate">{audioFile.name}</span>
                    <button type="button" aria-label="Remover áudio" onClick={() => setAudioFile(null)} className="ml-2 shrink-0 text-muted-foreground hover:text-foreground">
                      <X className="size-4" />
                    </button>
                  </div>
                )}
              </div>
              <FieldError id="audio-error" message={fieldErrors.audio} />
            </div>

            <div className="flex flex-col gap-2">
              <label htmlFor="cover-pick" className="text-sm font-medium">Capa *</label>
              <div className="flex flex-col sm:flex-row sm:items-center gap-4">
                <Button
                  type="button"
                  variant="outline"
                  id="cover-pick"
                  onClick={() => document.getElementById('cover-upload')?.click()}
                  aria-invalid={Boolean(fieldErrors.cover)}
                  aria-describedby={fieldErrors.cover ? "cover-error" : undefined}
                  className="w-full sm:w-auto shrink-0"
                >
                  <ImageIcon className="mr-2 size-4" />
                  {coverFile ? "Alterar capa" : "Selecionar capa"}
                </Button>
                <input
                  id="cover-upload"
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0]
                    e.target.value = ""
                    if (file) setCoverToCrop(file)
                  }}
                />
                {coverFile && (
                  <div className="flex min-w-0 flex-1 items-center justify-between rounded-md bg-muted/50 px-3 py-2 text-sm">
                    <span className="truncate">{coverFile.name}</span>
                    <button type="button" aria-label="Remover capa" onClick={() => setCoverFile(null)} className="ml-2 shrink-0 text-muted-foreground hover:text-foreground">
                      <X className="size-4" />
                    </button>
                  </div>
                )}
              </div>
              <FieldError id="cover-error" message={fieldErrors.cover} />
            </div>
          </div>

          <div className="grid gap-6 sm:grid-cols-2">
            <div className="space-y-2">
              <label htmlFor="title" className="text-sm font-medium">
                Título *
              </label>
              <Input
                id="title"
                value={title}
                onChange={(e) => {
                  setTitle(e.target.value)
                  setFieldErrors((errors) => ({ ...errors, title: undefined }))
                }}
                placeholder="Ex: Em Família"
                aria-invalid={Boolean(fieldErrors.title)}
                aria-describedby={fieldErrors.title ? "title-error" : undefined}
              />
              <FieldError id="title-error" message={fieldErrors.title} />
            </div>
            
            <div className="space-y-2">
              <label htmlFor="artist" className="text-sm font-medium">
                Artista *
              </label>
              <Input
                id="artist"
                value={artist}
                onChange={(e) => {
                  setArtist(e.target.value)
                  setFieldErrors((errors) => ({ ...errors, artist: undefined }))
                }}
                placeholder="Ex: 680 Santão"
                aria-invalid={Boolean(fieldErrors.artist)}
                aria-describedby={fieldErrors.artist ? "artist-error" : undefined}
              />
              <FieldError id="artist-error" message={fieldErrors.artist} />
            </div>
          </div>

          {/* Optional, so out of the way until wanted. */}
          <details className="group border-border rounded-lg border px-4 py-3 [&[open]]:pb-5">
            <summary className="text-foreground flex cursor-pointer list-none items-center justify-between text-sm font-medium [&::-webkit-details-marker]:hidden">
              Mais detalhes (opcional)
              <ChevronDown className="text-muted-foreground size-4 transition-transform group-open:rotate-180" />
            </summary>
            <div className="mt-4">
          <div className="grid gap-6 sm:grid-cols-3">
            <div className="space-y-2">
              <label htmlFor="album" className="text-sm font-medium">
                Álbum
              </label>
              <Input
                id="album"
                value={album}
                onChange={(e) => setAlbum(e.target.value)}
                placeholder="Opcional"
              />
            </div>
            <div className="space-y-2">
              <label htmlFor="year" className="text-sm font-medium">
                Ano
              </label>
              <Input
                id="year"
                type="number"
                value={year}
                min={MIN_YEAR}
                max={new Date().getFullYear()}
                onChange={(e) => {
                  setYear(e.target.value)
                  setFieldErrors((errors) => ({ ...errors, year: undefined }))
                }}
                placeholder="Ex.: 2024"
                aria-invalid={Boolean(fieldErrors.year)}
                aria-describedby={fieldErrors.year ? "year-error" : undefined}
              />
              <FieldError id="year-error" message={fieldErrors.year} />
            </div>
            <div className="space-y-2">
              <label htmlFor="genre" className="text-sm font-medium">
                Género
              </label>
              <Input
                id="genre"
                list="genre-options"
                value={genre}
                onChange={(e) => setGenre(e.target.value)}
                placeholder="Escolhe ou escreve"
              />
              <datalist id="genre-options">
                {GENRE_OPTIONS.map((option) => (
                  <option key={option} value={option} />
                ))}
              </datalist>
            </div>
          </div>
            </div>
          </details>
          {coverToCrop ? (
            <ImageCropper
              file={coverToCrop}
              title="Ajustar capa"
              aspect={1}
              outputWidth={1000}
              keepTransparency
              onCancel={() => setCoverToCrop(null)}
              onConfirm={(blob) => {
                setCoverFile(toCoverFile(blob))
                setCoverToCrop(null)
                setFieldErrors((errors) => ({ ...errors, cover: undefined }))
              }}
            />
          ) : null}

          <div className="pt-6">
            <Button type="submit" size="lg" className="w-full sm:w-auto" disabled={isSubmitting}>
              {isSubmitting ? (
                <>
                  <Loader2 className="mr-2 size-4 animate-spin" />
                  <span aria-live="polite">{step ?? "A enviar…"}</span>
                </>
              ) : (
                <>
                  <Upload className="mr-2 size-4" />
                  Submeter música
                </>
              )}
            </Button>
            {isSubmitting ? (
              <p className="text-muted-foreground mt-2 text-xs">
                Mantém esta página aberta até terminar.
              </p>
            ) : null}
          </div>
          </fieldset>
        </form>
        {signedIn ? <MySubmissionsList state={mySubmissions} /> : null}
        <SignInDialog open={signInOpen} onClose={() => setSignInOpen(false)} />
      </div>

      <ModalSheet
        open={feedback !== null}
        onClose={() => setFeedback(null)}
        ariaLabel={feedback?.title ?? "Resultado"}
        className="max-w-sm p-6"
        style={{ paddingBottom: "max(1.5rem, env(safe-area-inset-bottom))" }}
      >
        {feedback ? (
          <div className="flex flex-col items-center text-center">
            <div
              className={cn(
                "mb-4 flex size-12 items-center justify-center rounded-full",
                feedback.isSuccess
                  ? "bg-success/10 text-success"
                  : "bg-destructive/10 text-destructive"
              )}
            >
              {feedback.isSuccess ? (
                <Check className="size-6" />
              ) : (
                <AlertCircle className="size-6" />
              )}
            </div>
            <h2 className="mb-2 text-lg font-semibold tracking-tight">
              {feedback.title}
            </h2>
            <p className="text-muted-foreground mb-6 text-sm text-pretty">
              {feedback.message}
            </p>
            {feedback.isSuccess ? (
              <Button
                className="w-full"
                onClick={() => {
                  setFeedback(null)
                  navigate("/", { replace: true })
                }}
              >
                Voltar ao início
              </Button>
            ) : (
              <div className="flex w-full flex-col gap-2">
                <Button
                  className="w-full"
                  onClick={(event) => {
                    setFeedback(null)
                    void handleSubmit(event as unknown as React.FormEvent)
                  }}
                >
                  Tentar de novo
                </Button>
                <Button
                  variant="ghost"
                  className="w-full"
                  onClick={() => setFeedback(null)}
                >
                  Fechar
                </Button>
              </div>
            )}
          </div>
        ) : null}
      </ModalSheet>
    </div>
  )
}
