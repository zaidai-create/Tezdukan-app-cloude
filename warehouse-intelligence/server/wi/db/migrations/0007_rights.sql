-- Who may touch what. Runs last, so every object above is covered.

revoke all on schema wi from public;
revoke all on all tables in schema wi from public;
revoke execute on all functions in schema wi from public;
grant usage on schema wi to wi_app, wi_worker;
grant usage on all sequences in schema wi to wi_app, wi_worker;

-- Everyone may read the records, except secrets of sign-in.
grant select on all tables in schema wi to wi_app, wi_worker;
revoke select on wi.person, wi.session, wi.login_attempt from wi_app, wi_worker;
grant select (id, name, role, phone, language, badge_tag, active, created_at) on wi.person to wi_app, wi_worker;
grant select (id, person_id, device, created_at, last_seen_at, expires_at, revoked_at) on wi.session to wi_app;
revoke select on wi.push_subscription from wi_app;
grant select (endpoint, person_id, created_at, failed_at) on wi.push_subscription to wi_app;
grant select on wi.push_subscription to wi_worker;

-- The web server writes catalogue data and settings directly after checking the person's right.
-- It has no write access to people, sessions, permissions, stock, the event log or labels.
grant insert, update on wi.site, wi.supplier, wi.customer, wi.zone, wi.product, wi.barcode, wi.document, wi.camera, wi.evidence,
  wi.notification, wi.wa_message, wi.product_photo, wi.request to wi_app;
grant insert, update, delete on wi.invoice_line, wi.camera_zone, wi.push_subscription, wi.evidence_link to wi_app;
grant delete on wi.barcode, wi.product_alias to wi_app;
revoke insert on wi.site from wi_app;

-- Cameras, documents, learning and messages.
grant insert, update on wi.document, wi.invoice, wi.camera_health, wi.camera_gap, wi.evidence, wi.movement, wi.movement_view, wi.tag_sighting, wi.presence,
  wi.frame, wi.question, wi.model, wi.dataset, wi.shadow_score, wi.job, wi.notification, wi.wa_message, wi.product_photo to wi_worker;
grant insert, update, delete on wi.invoice_line, wi.evidence_link, wi.visible_count, wi.gate_check, wi.bookmark to wi_worker;
grant insert on wi.dataset_item, wi.model_decision to wi_worker;
grant insert on wi.cloud_use to wi_app, wi_worker;
grant update (failed_at) on wi.push_subscription to wi_worker;
grant delete on wi.job, wi.push_subscription, wi.shadow_score to wi_worker;
-- A machine may ask a question or withdraw it. It may not answer one.
revoke insert, update on wi.question from wi_worker;
grant insert (id, kind, subject_id, data, reason, priority, model_id, model_score, expires_at) on wi.question to wi_worker;
grant update (priority, sent_at, withdrawn_at, data) on wi.question to wi_worker;
-- Both may fill in what an invoice says. Its state changes only through invoice_confirm and
-- invoice_cancel, which need a signed-in person.
revoke insert, update on wi.invoice from wi_worker;
grant insert (id, document_id, supplier_id, number, invoice_date, due_date, subtotal_paisa, discount_paisa, tax_paisa, other_paisa, total_paisa, checks, confidence, duplicate_of) on wi.invoice to wi_app, wi_worker;
grant update (supplier_id, number, invoice_date, due_date, subtotal_paisa, discount_paisa, tax_paisa, other_paisa, total_paisa, checks, confidence, duplicate_of) on wi.invoice to wi_app, wi_worker;

-- Harmless helpers used by views and generated columns.
grant execute on function wi.code(text, bigint), wi.label_code(bigint), wi.label_clean(text), wi.alias_norm(text), wi.line_piece_cost(wi.invoice_line),
  wi.fail(text, text, jsonb), wi.event_digest(wi.event), wi.event_chain_broken_at(), wi.carton_pieces(uuid), wi.invoice_compare(uuid, uuid), wi.dispatch_compare(uuid),
  wi.gate_day(date), wi.wa_used(date), wi.may(wi.person_role, text), wi.touch(), wi.never_changes(), wi.movement_guard(), wi.tx_must_balance() to wi_app, wi_worker;
do $$ declare f record; begin
  -- Trigram and encryption helpers from the extensions.
  for f in select p.oid::regprocedure r from pg_proc p join pg_depend d on d.objid = p.oid and d.deptype = 'e' join pg_extension e on e.oid = d.refobjid
            where p.pronamespace = 'wi'::regnamespace and e.extname = 'pg_trgm' loop
    execute format('grant execute on function %s to wi_app, wi_worker', f.r);
  end loop;
end $$;

-- Actions of a signed-in person. Each one checks the token and the person's right by itself.
grant execute on function wi.me(text), wi.require(text, text), wi.sign_in(uuid, text, text, text, int), wi.sign_out(text), wi.session_seen(text),
  wi.setup(text, text, text, text, text), wi.person_save(text, uuid, text, wi.person_role, text, text, int, boolean, text),
  wi.permission_set(text, wi.person_role, text, boolean), wi.shift_set(text, uuid, boolean),
  wi.labels_print(text, int), wi.carton_label(text, text, uuid, int, uuid), wi.carton_move_to(text, text, uuid), wi.carton_open(text, text),
  wi.bulk_open(text, uuid, int, int), wi.carton_take(text, text, int, uuid, text), wi.stock_opening(text, uuid, int, int, int),
  wi.stock_damage(text, uuid, int, text, text, int), wi.stock_return(text, text, uuid, int, text, int, text, uuid),
  wi.count_enter(text, uuid, int), wi.count_decide(text, uuid, boolean, text), wi.stock_reverse(text, bigint, text),
  wi.invoice_confirm(text, uuid), wi.invoice_cancel(text, uuid, text), wi.invoice_by_hand(text, uuid, uuid),
  wi.change_note(text, text, text, text, uuid, jsonb, jsonb),
  wi.payment_record(text, uuid, bigint, uuid, date, text, text), wi.payment_undo(text, uuid),
  wi.case_close(text, uuid, text, text),
  wi.receiving_open(text, uuid, uuid, text, text), wi.receiving_count(text, uuid, uuid, int, int, int, int), wi.receiving_label(text, uuid, text, uuid, int, uuid),
  wi.receiving_unlabel(text, uuid, text), wi.receiving_done(text, uuid), wi.receiving_cancel(text, uuid, text), wi.receiving_verify(text, uuid, text),
  wi.receiving_link_invoice(text, uuid, uuid),
  wi.dispatch_create(text, uuid, jsonb, text, text, text), wi.dispatch_authorise(text, uuid, int), wi.dispatch_load_carton(text, uuid, text),
  wi.dispatch_unload_carton(text, uuid, text), wi.dispatch_load_count(text, uuid, uuid, int, int, int), wi.dispatch_close(text, uuid, text),
  wi.dispatch_ask_owner(text, uuid, text), wi.dispatch_cancel(text, uuid, text),
  wi.question_answer(text, uuid, wi.answer), wi.movement_review(text, uuid, wi.answer), wi.movement_explain(text, uuid, text, uuid, text, uuid),
  wi.frame_fix(text, uuid, jsonb), wi.model_rollback(text, uuid, text) to wi_app;

-- Both: ask for work or a count, note a machine event, open or settle a case because facts changed.
grant execute on function wi.job_add(text, jsonb, text, timestamptz), wi.count_ask(uuid, wi.account, uuid, int, text),
  wi.event_from_machine(wi.actor_kind, text, text, uuid, jsonb, jsonb) to wi_app, wi_worker;
grant execute on function wi.case_open(text, text, uuid, jsonb, double precision, jsonb), wi.case_settled(text, text, uuid, text), wi.case_refresh(uuid, text), wi.carton_seen(uuid, uuid, uuid, timestamptz), wi.request_tidy() to wi_worker;
-- Only the web server passes on a person's WhatsApp answer, after checking Meta's signature. The
-- camera and learning processes cannot answer their own questions.
grant execute on function wi.question_answer_by_phone(text, uuid, wi.answer) to wi_app;
