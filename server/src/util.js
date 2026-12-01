import { z } from 'zod'
import { db } from './db.js'

export class HttpError extends Error { constructor(status, message) { super(message); this.status = status } }
export const bad = (m = 'بيانات غير صحيحة') => new HttpError(400, m)
export const notFound = (m = 'غير موجود') => new HttpError(404, m)

/** Parse with zod; throws 400 with the first problem. */
export function parse(schema, data) {
  const r = schema.safeParse(data)
  if (!r.success) throw new HttpError(400, 'بيانات غير صحيحة: ' + r.error.issues.map(i => i.path.join('.') + ' ' + i.message).join(' | '))
  return r.data
}

/** Fetch a row only if it belongs to the caller's office (tenant isolation). */
export function own(table, id, officeId) {
  const row = db.prepare(`SELECT * FROM ${table} WHERE id=? AND office_id=?`).get(Number(id), officeId)
  if (!row) throw notFound()
  return row
}

export const z_ = z
export const phone = z.string().trim().regex(/^[0-9+]{8,15}$/, 'رقم موبايل غير صحيح')
export const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'تاريخ غير صحيح')
export const isoDateTime = z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/, 'وقت غير صحيح')
export const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/)

export const patchSql = (table, id, fields, extraWhere = '', extraArgs = []) => {
  const keys = Object.keys(fields)
  if (!keys.length) throw bad('مفيش حاجة للتعديل')
  db.prepare(`UPDATE ${table} SET ${keys.map(k => `${k}=@${k}`).join(',')} WHERE id=@__id ${extraWhere}`).run({ ...fields, __id: id, ...Object.fromEntries(extraArgs.map((v, i) => ['x' + i, v])) })
}
