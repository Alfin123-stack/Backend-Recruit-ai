-- RecruitAI — bucket CV PRIVAT.
--
-- ⚠️ JALANKAN SETELAH backend + frontend baru ter-deploy.
--    Frontend lama membuka CV lewat URL publik/storage-client dan akan berhenti bekerja begitu bucket privat.
--    Frontend baru membuka CV lewat signed URL dari backend (service role), jadi HR tidak perlu policy baca.
--    Baris lama yang masih menyimpan URL publik tetap bisa dibuka: backend menandatangani ulang tiap kali.

update storage.buckets set public = false where id = 'cv_candidate';

do $$
declare p record;
begin
  -- Hapus policy lama pada bucket CV (termasuk "HR boleh membaca semua CV").
  for p in
    select policyname from pg_policies
    where schemaname = 'storage' and tablename = 'objects'
      and (coalesce(qual, '') ilike '%cv_candidate%' or coalesce(with_check, '') ilike '%cv_candidate%')
  loop
    execute format('drop policy %I on storage.objects', p.policyname);
  end loop;
end $$;

-- Kandidat hanya boleh mengunggah/melihat/menghapus file di folder miliknya sendiri ({user_id}/...).
create policy "cv owner insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'cv_candidate' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "cv owner select" on storage.objects for select to authenticated
  using (bucket_id = 'cv_candidate' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "cv owner delete" on storage.objects for delete to authenticated
  using (bucket_id = 'cv_candidate' and (storage.foldername(name))[1] = auth.uid()::text);

-- ROLLBACK (manual): update storage.buckets set public = true where id = 'cv_candidate';
