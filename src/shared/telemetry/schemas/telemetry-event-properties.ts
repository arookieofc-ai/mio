import { z } from 'zod'
import { lazyZodSchema } from '../../schema/lazy-zod-schema'

/** Event properties reject unknown keys and build only when their event is parsed. */
export function telemetryEventProperties<Shape extends z.core.$ZodLooseShape>(shape: () => Shape) {
  return lazyZodSchema(() => z.object(shape()).strict())
}
