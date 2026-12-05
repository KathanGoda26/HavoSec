export async function loadOptions(list, filters) {
  const items = []
  for (let offset = 0; offset <= 100000; offset += 100) {
    const page = await list({ ...filters, limit: 100, offset })
    items.push(...page.items)
    if (!page.items.length || items.length >= page.total) break
  }
  return items
}
