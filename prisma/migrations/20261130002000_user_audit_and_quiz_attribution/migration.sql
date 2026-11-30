-- Add account audit fields and per-quiz editor attribution.
-- IF NOT EXISTS makes this safe for databases where any of these additions
-- were applied manually while the previous migration was already recorded.
ALTER TABLE "User"
  ADD COLUMN IF NOT EXISTS "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ADD COLUMN IF NOT EXISTS "lastLoginAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "isActive" BOOLEAN NOT NULL DEFAULT true;

ALTER TABLE "ManagedQuizMark"
  ADD COLUMN IF NOT EXISTS "firstQuizUpdatedById" TEXT,
  ADD COLUMN IF NOT EXISTS "secondQuizUpdatedById" TEXT;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ManagedQuizMark_firstQuizUpdatedById_fkey') THEN
    ALTER TABLE "ManagedQuizMark" ADD CONSTRAINT "ManagedQuizMark_firstQuizUpdatedById_fkey"
      FOREIGN KEY ("firstQuizUpdatedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ManagedQuizMark_secondQuizUpdatedById_fkey') THEN
    ALTER TABLE "ManagedQuizMark" ADD CONSTRAINT "ManagedQuizMark_secondQuizUpdatedById_fkey"
      FOREIGN KEY ("secondQuizUpdatedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;
