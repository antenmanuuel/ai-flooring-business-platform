import { cloneElement, isValidElement, useId } from 'react'

// A label around its input, with a red error message underneath. The input is marked invalid and pointed at the
// message, so screen readers announce the error with the field.
function Field({ label, error, children }) {
  const errorId = useId()
  const input =
    error && isValidElement(children)
      ? cloneElement(children, { 'aria-invalid': true, 'aria-describedby': errorId })
      : children
  return (
    <div>
      <label className="block text-sm font-medium">
        {label}
        {input}
      </label>
      {error && (
        <p id={errorId} className="mt-1 text-xs text-red-700">
          {error}
        </p>
      )}
    </div>
  )
}

export default Field
