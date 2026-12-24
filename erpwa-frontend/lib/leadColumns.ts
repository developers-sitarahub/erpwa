/** Which column of an imported sheet holds what; -1 if it isn't there. */
export interface LeadColumns {
  person: number
  company: number
  phone: number
  email: number
  city: number
}

/** Read the columns from the first row, or use the default order without one. */
export function findLeadColumns(firstRow: unknown[]): {
  hasHeader: boolean
  columns: LeadColumns
} {
  const cells = firstRow.map((cell) => String(cell ?? '').toLowerCase().trim())

  // A row with a phone number in it is already a contact
  const hasHeader = !cells.some((cell) => cell.replace(/\D/g, '').length >= 7)
  if (!hasHeader) {
    return { hasHeader, columns: { company: 0, phone: 1, email: 2, city: 3, person: 4 } }
  }

  const find = (test: (cell: string) => boolean) => cells.findIndex(test)
  const isEmail = (cell: string) => cell.includes('mail')
  const isCompany = (cell: string) =>
    /company|business|firm|organi[sz]ation|shop|store|brand/.test(cell) &&
    !/number|phone|mobile/.test(cell) &&
    !isEmail(cell)
  const isPhone = (cell: string) =>
    /mobile|phone|number|whatsapp/.test(cell) && !cell.includes('name')

  const company = find(isCompany)
  let phone = find(isPhone)
  // A column called just "Contact" usually holds the number
  if (phone === -1) phone = find((cell) => /^contacts?$/.test(cell))
  const person = cells.findIndex(
    (cell, i) =>
      i !== phone &&
      /name|person|contact|customer|owner/.test(cell) &&
      !isCompany(cell) &&
      !isPhone(cell) &&
      !isEmail(cell),
  )

  return {
    hasHeader,
    columns: {
      person,
      company: company === -1 && person === -1 ? 0 : company,
      phone: phone === -1 ? 1 : phone,
      email: find(isEmail),
      city: find((cell) => cell.includes('city') || cell.includes('location')),
    },
  }
}
