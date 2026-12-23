import { useEffect, useRef, useState } from 'react'
import { checkPhotos } from './quoteForm'

// The request's photos: `kept` are URLs of photos already saved (when editing), `photos` are newly chosen files
// ({ id, file, url } with a local preview, freed when removed or when leaving the page). Both count toward the limit.
export function usePhotos(existing = []) {
  const [kept, setKept] = useState(existing)
  const [photos, setPhotos] = useState([])
  const [error, setError] = useState('')
  const nextId = useRef(1)
  const photosRef = useRef(photos)
  useEffect(() => {
    photosRef.current = photos
  }, [photos])
  useEffect(() => () => photosRef.current.forEach((photo) => URL.revokeObjectURL(photo.url)), [])

  function add(files) {
    const { accepted, problems } = checkPhotos(files, kept.length + photos.length)
    const added = accepted.map((file) => ({ id: nextId.current++, file, url: URL.createObjectURL(file) }))
    setPhotos([...photos, ...added])
    setError(problems.join(' '))
  }

  function remove(id) {
    URL.revokeObjectURL(photos.find((p) => p.id === id).url)
    setPhotos(photos.filter((p) => p.id !== id))
    setError('')
  }

  function removeKept(url) {
    setKept(kept.filter((u) => u !== url))
    setError('')
  }

  return { kept, photos, error, setError, add, remove, removeKept }
}
