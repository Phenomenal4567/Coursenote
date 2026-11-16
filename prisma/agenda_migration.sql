-- CourseNotes Database Migration: School Agenda
-- Run this in your Supabase SQL Editor (Supabase Dashboard -> SQL Editor -> New Query)

-- 1. Create agenda_items table
CREATE TABLE IF NOT EXISTS agenda_items (
  id          UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  title       TEXT NOT NULL,
  message     TEXT NOT NULL,
  event_date  TIMESTAMPTZ,
  created_at  TIMESTAMPTZ DEFAULT NOW(),
  updated_at  TIMESTAMPTZ DEFAULT NOW()
);

-- 2. Indexes for sorting and filtering
CREATE INDEX IF NOT EXISTS idx_agenda_items_created_at ON agenda_items(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_agenda_items_event_date ON agenda_items(event_date);

-- 3. Enable Row-Level Security (RLS)
ALTER TABLE agenda_items ENABLE ROW LEVEL SECURITY;

-- 4. Policies: Public read, service role write
DROP POLICY IF EXISTS "Public read agenda_items" ON agenda_items;
CREATE POLICY "Public read agenda_items"
  ON agenda_items FOR SELECT USING (true);

DROP POLICY IF EXISTS "Service role all on agenda_items" ON agenda_items;
CREATE POLICY "Service role all on agenda_items"
  ON agenda_items FOR ALL USING (auth.role() = 'service_role');

-- 5. Updated_at Trigger
CREATE OR REPLACE FUNCTION update_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS agenda_items_updated_at ON agenda_items;
CREATE TRIGGER agenda_items_updated_at
  BEFORE UPDATE ON agenda_items
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();
