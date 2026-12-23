import { MAX_PHOTOS, PHOTO_TYPES } from './quoteForm'

// The quote request's photos: previews with remove buttons, an "Add photos" tile, and any problem with the files.
// `kept` are URLs of photos already saved (when editing); `photos` are new files { id, file, url } with local previews.
function PhotoPicker({ kept = [], photos, error, onAdd, onRemove, onRemoveKept }) {
  const count = kept.length + photos.length
  function handleChange(e) {
    const files = [...e.target.files]
    e.target.value = '' // lets the client pick the same file again after removing it
    onAdd(files)
  }

  return (
    <>
      <h2 className="mt-10 font-serif text-2xl font-medium">Photos</h2>
      <p className="mt-1 text-sm text-muted">
        Optional. Up to {MAX_PHOTOS} photos of the rooms (JPG, PNG or WebP, up to 5 MB each).
      </p>
      {error && (
        <p role="alert" className="mt-3 rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {error}
        </p>
      )}
      <div className="mt-4 flex flex-wrap gap-3">
        {kept.map((url, i) => (
          <div key={url} className="relative">
            <img src={url} alt={`Saved photo ${i + 1}`} className="h-24 w-24 rounded-md border border-line object-cover" />
            <button
              type="button"
              onClick={() => onRemoveKept(url)}
              aria-label={`Remove saved photo ${i + 1}`}
              className="absolute -top-2 -right-2 h-6 w-6 rounded-full border border-line bg-white text-sm leading-none hover:text-red-700"
            >
              ×
            </button>
          </div>
        ))}
        {photos.map((photo) => (
          <div key={photo.id} className="relative">
            <img src={photo.url} alt={photo.file.name} className="h-24 w-24 rounded-md border border-line object-cover" />
            <button
              type="button"
              onClick={() => onRemove(photo.id)}
              aria-label={`Remove ${photo.file.name}`}
              className="absolute -top-2 -right-2 h-6 w-6 rounded-full border border-line bg-white text-sm leading-none hover:text-red-700"
            >
              ×
            </button>
          </div>
        ))}
        {count < MAX_PHOTOS && (
          <label className="flex h-24 w-24 cursor-pointer items-center justify-center rounded-md border border-dashed border-line bg-white text-center text-xs text-muted hover:border-ink/30">
            + Add photos
            <input type="file" multiple accept={PHOTO_TYPES.join(',')} onChange={handleChange} className="sr-only" />
          </label>
        )}
      </div>
      <p className="mt-2 text-xs text-muted">
        {count} of {MAX_PHOTOS} added
      </p>
    </>
  )
}

export default PhotoPicker
