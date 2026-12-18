import * as React from "react"
import { useNavigate } from "react-router-dom"
import { Upload, X, FileAudio, ImageIcon, Check } from "lucide-react"

import { Button } from "@workspace/ui/components/button"
import { Input } from "@workspace/ui/components/input"
import { cn } from "@workspace/ui/lib/utils"
import { SignInDialog } from "@/components/auth/sign-in-dialog"
import { ImageCropper } from "@/components/profile/image-cropper"
import { toCoverFile } from "@/lib/cover-file"
import { useAuth } from "@/hooks/useAuth"
import { supabase } from "@/lib/supabase"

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
  const [error, setError] = React.useState<string | null>(null)

  const [feedback, setFeedback] = React.useState<{isOpen: boolean, isSuccess: boolean, title: string, message: string} | null>(null)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!session?.user.id) return
    if (!title || !artist || !audioFile || !coverFile) {
      setError("Por favor, preenche todos os campos obrigatórios e adiciona o ficheiro de áudio e a capa.")
      return
    }

    setIsSubmitting(true)
    setError(null)

    try {
      // 1. Upload audio
      const safeName = `${artist} - ${title}`.replace(/[^a-z0-9 _-]/gi, '').trim().replace(/\s+/g, '_')
      
      const audioExt = audioFile.name.split('.').pop()
      const audioPath = `${session.user.id}/${Date.now()}_${safeName}.${audioExt}`
      const { error: audioError } = await supabase!.storage
        .from("submissions")
        .upload(audioPath, audioFile)
      
      if (audioError) throw audioError

      // 2. Upload cover
      const cover = await normalizeCover(coverFile)
      const coverExt = cover.name.split('.').pop()
      const coverPath = `${session.user.id}/${Date.now()}_${safeName}_cover.${coverExt}`
      const { error: coverError } = await supabase!.storage
        .from("submissions")
        .upload(coverPath, cover)
      
      if (coverError) throw coverError

      // 3. Insert into song_submissions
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

      // Done
      setFeedback({ isOpen: true, isSuccess: true, title: "Submetida com sucesso!", message: "A tua música foi enviada e será analisada pela equipa." })
    } catch (err) {
      console.error(err)
      setFeedback({ isOpen: true, isSuccess: false, title: "Erro no envio", message: "Ocorreu um erro ao enviar a música. Tenta novamente." })
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <div className="flex w-full flex-col p-4 pb-32 sm:p-6 md:p-8">
      <div className="mx-auto w-full max-w-2xl">
        <div className="mb-8 flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
              Submeter Música
            </h1>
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

        <form onSubmit={handleSubmit} className="space-y-6">
          <fieldset disabled={!signedIn} className="space-y-6 disabled:opacity-60">
          {error && (
            <div className="rounded-lg bg-destructive/10 p-4 text-sm text-destructive">
              {error}
            </div>
          )}

          <div className="grid gap-6 sm:grid-cols-2">
            <div className="space-y-2">
              <label htmlFor="title" className="text-sm font-medium">
                Título *
              </label>
              <Input
                id="title"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Ex: Em Família"
                required
              />
            </div>
            
            <div className="space-y-2">
              <label htmlFor="artist" className="text-sm font-medium">
                Artista *
              </label>
              <Input
                id="artist"
                value={artist}
                onChange={(e) => setArtist(e.target.value)}
                placeholder="Ex: 680 Santão"
                required
              />
            </div>
          </div>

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
                onChange={(e) => setYear(e.target.value)}
                placeholder="Opcional"
              />
            </div>
            <div className="space-y-2">
              <label htmlFor="genre" className="text-sm font-medium">
                Género
              </label>
              <Input
                id="genre"
                value={genre}
                onChange={(e) => setGenre(e.target.value)}
                placeholder="Opcional"
              />
            </div>
          </div>

          <div className="space-y-4 pt-4">
            <div className="flex flex-col gap-2">
              <label className="text-sm font-medium">Ficheiro de Áudio (.mp3) *</label>
              <div className="flex flex-col sm:flex-row sm:items-center gap-4">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => document.getElementById('audio-upload')?.click()}
                  className="w-full sm:w-auto shrink-0"
                >
                  <FileAudio className="mr-2 size-4" />
                  {audioFile ? "Alterar Áudio" : "Selecionar Áudio"}
                </Button>
                <input
                  id="audio-upload"
                  type="file"
                  accept=".mp3,audio/mpeg"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0]
                    if (file) setAudioFile(file)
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
            </div>

            <div className="flex flex-col gap-2">
              <label className="text-sm font-medium">Capa *</label>
              <div className="flex flex-col sm:flex-row sm:items-center gap-4">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => document.getElementById('cover-upload')?.click()}
                  className="w-full sm:w-auto shrink-0"
                >
                  <ImageIcon className="mr-2 size-4" />
                  {coverFile ? "Alterar Capa" : "Selecionar Capa"}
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
                    <button type="button" onClick={() => setCoverFile(null)} className="ml-2 shrink-0 text-muted-foreground hover:text-foreground">
                      <X className="size-4" />
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>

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
              }}
            />
          ) : null}

          <div className="pt-6">
            <Button type="submit" size="lg" className="w-full sm:w-auto" disabled={isSubmitting}>
              {isSubmitting ? (
                <>A enviar…</>
              ) : (
                <>
                  <Upload className="mr-2 size-4" />
                  Submeter Música
                </>
              )}
            </Button>
          </div>
          </fieldset>
        </form>
        <SignInDialog open={signInOpen} onClose={() => setSignInOpen(false)} />
      </div>

      {feedback && feedback.isOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4">
          <div className="w-full max-w-sm bg-card rounded-xl shadow-lg border border-border overflow-hidden animate-in fade-in zoom-in-95 duration-200">
            <div className="p-6 text-center flex flex-col items-center">
              <div className={cn("size-12 rounded-full flex items-center justify-center mb-4", feedback.isSuccess ? "bg-success/10 text-success" : "bg-destructive/10 text-destructive")}>
                {feedback.isSuccess ? <Check className="size-6" /> : <X className="size-6" />}
              </div>
              <h2 className="text-xl font-bold mb-2">{feedback.title}</h2>
              <p className="text-muted-foreground text-sm mb-6">{feedback.message}</p>
              <Button onClick={() => {
                setFeedback(null)
                if (feedback.isSuccess) navigate("/", { replace: true })
              }} className="w-full" variant={feedback.isSuccess ? "default" : "destructive"}>
                Entendido
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
