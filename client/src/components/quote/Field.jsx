// A label around its input, with a red error message underneath.
function Field({ label, error, children }) {
  return (
    <div>
      <label className="block text-sm font-medium">
        {label}
        {children}
      </label>
      {error && <p className="mt-1 text-xs text-red-700">{error}</p>}
    </div>
  )
}

export default Field
