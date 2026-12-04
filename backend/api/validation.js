import { z } from 'zod';

// Request-body schemas. Ranges are deliberately generous (plausibility, not
// clinical limits): they reject typos and wrong types, not sick patients.

export const hospitalResourcesSchema = z.object({
  avail_icu_beds: z.number().int().min(0),
  avail_gen_beds: z.number().int().min(0),
  avail_ventilators: z.number().int().min(0),
  current_load_pct: z.number().min(0).max(100),
});

export const vitalsSchema = z.object({
  source: z.string().max(50).optional(),
  heart_rate: z.number().min(0).max(300),
  systolic_bp: z.number().min(0).max(300),
  diastolic_bp: z.number().min(0).max(250),
  spo2: z.number().min(0).max(100),
  respiratory_rate: z.number().min(0).max(100),
  temperature: z.number().min(20).max(45),
  gcs_score: z.number().int().min(3).max(15),
});

export const locationSchema = z.object({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
});

export const newPatientSchema = z.object({
  ambulance_id: z.string().uuid().nullable().optional(),
  age: z.number().int().min(0).max(120).optional(),
  sex: z.enum(['male', 'female', 'unknown']).optional(),
  chief_complaint: z.string().trim().min(1).max(500),
  mechanism_of_injury: z.string().trim().max(500).optional(),
});

export const internalBroadcastSchema = z.object({
  event: z.string().min(1).max(64),
  payload: z.record(z.unknown()),
});

// Socket message from an ambulance device: re-broadcast only if it parses
export const ambulanceLocationMessageSchema = locationSchema.extend({
  ambulance_id: z.string().min(1).max(64),
});

/**
 * Express middleware: validates req.body against a zod schema.
 * On failure responds 400 with the offending fields; on success replaces
 * req.body with the parsed (unknown keys stripped) object.
 */
export function validateBody(schema) {
  return (req, res, next) => {
    const result = schema.safeParse(req.body ?? {});
    if (!result.success) {
      return res.status(400).json({
        error: 'Invalid request body',
        code: 'VALIDATION_ERROR',
        details: result.error.issues.map((i) => ({ field: i.path.join('.'), message: i.message })),
      });
    }
    req.body = result.data;
    next();
  };
}
