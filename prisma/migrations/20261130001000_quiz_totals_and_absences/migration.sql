ALTER TABLE "ManagedQuizMark"
  ADD COLUMN "firstQuizAbsent" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "secondQuizAbsent" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "ManagedMarkScheme" ADD COLUMN "updatedById" TEXT;
ALTER TABLE "ManagedMarkScheme" ADD CONSTRAINT "ManagedMarkScheme_updatedById_fkey" FOREIGN KEY ("updatedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "ManagedQuizTotal" (
  "id" TEXT NOT NULL,
  "classId" TEXT NOT NULL,
  "subjectId" TEXT NOT NULL,
  "academicYear" TEXT NOT NULL,
  "term" TEXT NOT NULL,
  "total" INTEGER NOT NULL,
  "updatedById" TEXT,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ManagedQuizTotal_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ManagedQuizTotal_classId_fkey" FOREIGN KEY ("classId") REFERENCES "Class"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "ManagedQuizTotal_subjectId_fkey" FOREIGN KEY ("subjectId") REFERENCES "Subject"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "ManagedQuizTotal_updatedById_fkey" FOREIGN KEY ("updatedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "ManagedQuizTotal_classId_subjectId_academicYear_term_key"
  ON "ManagedQuizTotal"("classId", "subjectId", "academicYear", "term");
CREATE INDEX "ManagedQuizTotal_subjectId_academicYear_term_idx"
  ON "ManagedQuizTotal"("subjectId", "academicYear", "term");
