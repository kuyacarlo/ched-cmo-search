import { routeHref } from '../router.js';
import { emptyBlock, escapeHtml, errorBlock, icon, loadingBlock } from '../ui.js';

const EDITABLE_FIELDS = new Set([
  'code', 'title', 'lec', 'lab', 'lab_hours', 'rle_sl', 'rle_c', 'unit_hours',
  'units', 'prerequisite', 'co_requisite',
]);
const NUMERIC_FIELDS = new Set(['lec', 'lab', 'lab_hours', 'rle_sl', 'rle_c', 'unit_hours', 'units']);

function correctionKey(item) {
  return [item.program_slug, item.version_id, item.term_index, item.course_index].join('|');
}

function safeNumber(value) {
  if (value.trim() === '') return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : undefined;
}

function correctionFile(items) {
  return {
    schema_version: 1,
    created_at: new Date().toISOString(),
    instructions: 'Review each correction against the linked CHED source. Corrections are a shared overlay on Kurso and do not rewrite Kolehiyo source extraction files.',
    corrections: items,
  };
}

export function mountCurricula(root, ctx) {
  let index;
  let program = null;
  let corrections = [];
  let correctionService = 'Shared correction notes are loading.';
  let query = (ctx.query.q || '').trim();
  let discipline = (ctx.query.discipline || '').trim();

  root.innerHTML = `<section class="wrap section-pad">${loadingBlock('Loading curriculum index…')}</section>`;

  const load = async () => {
    try {
      const response = await fetch('/curricula/index.json');
      if (!response.ok) throw new Error(`Curriculum index returned ${response.status}.`);
      index = await response.json();
      try {
        const saved = await fetch('/api/v1/curricula/edits');
        if (!saved.ok) throw new Error(`service returned ${saved.status}`);
        const payload = await saved.json();
        corrections = Array.isArray(payload.data) ? payload.data : [];
        correctionService = 'Password protected and shared across Kurso.';
      } catch (error) {
        correctionService = `Shared edits unavailable (${error.message}).`;
      }
      await render();
    } catch (error) {
      root.innerHTML = `<section class="wrap section-pad">${errorBlock(`Could not load curriculum data: ${escapeHtml(error.message)}`)}</section>`;
    }
  };

  const correctionFor = (slug, versionId, termIndex, courseIndex) =>
    corrections.find((item) => correctionKey(item) === correctionKey({
      program_slug: slug, version_id: versionId, term_index: termIndex, course_index: courseIndex,
    }));

  const render = async () => {
    const selected = ctx.query.program || '';
    program = null;
    if (selected) {
      const response = await fetch(`/curricula/programs/${encodeURIComponent(selected)}.json`);
      if (!response.ok) throw new Error(`Program ${selected} was not found.`);
      program = await response.json();
    }
    if (program) renderProgram();
    else renderIndex();
  };

  const disciplines = () =>
    [...new Set((index?.programs || []).map((item) => item.discipline || 'Unclassified'))].sort((a, b) =>
      a.localeCompare(b),
    );

  const programCardHtml = (item) => {
    const href = routeHref('curricula', { program: item.slug });
    const status = item.status === 'extracted' ? 'PSG extracted' : 'No PSG data yet';
    return `<article class="doc-card" data-href="${escapeHtml(href)}">
      <p class="doc-card-meta"><span>${escapeHtml(item.discipline || 'Unclassified')}</span><span>${escapeHtml(status)}</span></p>
      <h3 class="doc-card-title"><a href="${escapeHtml(href)}">${escapeHtml(item.name)}</a></h3>
      <div class="doc-card-foot">
        <span class="cat-chip">${escapeHtml(`${item.course_count ?? 0} courses · ${item.term_count ?? 0} terms`)}</span>
        <a href="${escapeHtml(href)}" class="open-link"><span>Open</span>${icon('arrow_forward', 'btn-icon')}</a>
      </div>
    </article>`;
  };

  const renderIndex = () => {
    const list = disciplines();
    if (discipline && !list.includes(discipline)) discipline = '';
    const stats = index.stats || {};
    root.innerHTML = `
      <section class="wrap home-library">
        <div class="section-head">
          <div class="section-head-copy">
            <h1 class="headline-lg">Program curricula</h1>
            <p class="section-note">Course requirements extracted from CHED Policies, Standards and Guidelines. ${escapeHtml(stats.extracted_program_count ?? 0)} extracted programs · ${escapeHtml(stats.course_count ?? 0)} course rows · corrections are shared across Kurso.</p>
          </div>
          <div class="curriculum-tools inline-tools">
            <a class="btn-outline" href="/exports/kolehiyo-all-data.xlsx" download>Download editable Excel workbook</a>
            <a class="text-link-strong" href="/exports/kolehiyo-audit.html" target="_blank" rel="noopener noreferrer">Open audit workbook →</a>
            <button class="btn-quiet" type="button" data-export-corrections>Download my correction notes (${corrections.length})</button>
            <p class="muted-sm">${escapeHtml(correctionService)} Enter the editor password to save a change.</p>
          </div>
        </div>

        <div class="toolbar">
          <div class="segmented" role="group" aria-label="Browse mode">
            <a href="/memorandum-orders" class="seg">Memorandum Orders</a>
            <a href="/curricula" class="seg active" aria-current="page">Program Curriculums</a>
          </div>
        </div>

        <div class="filter-panel">
          <div class="search-field">
            ${icon('search', 'input-icon')}
            <label class="sr-only" for="program-search-input">Find a program</label>
            <input id="program-search-input" type="search" autocomplete="off" value="${escapeHtml(ctx.query.q || '')}" placeholder="Name, abbreviation, discipline, or alias…" />
          </div>
          <div class="filter-row filter-row-divider">
            <span class="filter-label">Discipline</span>
            <div class="chips" data-discipline-chips>
              <button type="button" class="chip chip-pill${discipline ? '' : ' active'}" data-discipline="" aria-pressed="${discipline ? 'false' : 'true'}">All</button>
              ${list
                .map(
                  (d) =>
                    `<button type="button" class="chip chip-pill${d === discipline ? ' active' : ''}" data-discipline="${escapeHtml(d)}" aria-pressed="${d === discipline}">${escapeHtml(d)}</button>`,
                )
                .join('')}
            </div>
          </div>
        </div>

        <div class="results-row">
          <div class="results-row-left">
            <span class="tabular" data-results-count></span>
            <button type="button" class="text-link" data-clear-filters hidden>Clear filters</button>
          </div>
        </div>

        <p class="sr-only" role="status" aria-live="polite" data-live-status></p>
        <div class="card-grid" data-cards></div>
      </section>`;

    const cardsEl = root.querySelector('[data-cards]');
    const resultsCountEl = root.querySelector('[data-results-count]');
    const clearBtn = root.querySelector('[data-clear-filters]');
    const searchInput = root.querySelector('#program-search-input');
    const chipsEl = root.querySelector('[data-discipline-chips]');
    const liveStatus = root.querySelector('[data-live-status]');

    const filteredItems = () =>
      (index.programs || []).filter((item) => {
        const haystack = [item.name, item.abbreviation, item.discipline, ...(item.aliases || [])]
          .join(' ')
          .toLowerCase();
        const disc = item.discipline || 'Unclassified';
        return (!query || haystack.includes(query.toLowerCase())) && (!discipline || disc === discipline);
      });

    const syncUrl = () => {
      ctx.replaceUrl(
        routeHref('curricula', {
          q: query.trim() || undefined,
          discipline: discipline || undefined,
        }),
      );
    };

    const renderItems = () => {
      const items = filteredItems();
      const filtered = Boolean(query.trim() || discipline);
      clearBtn.hidden = !filtered;
      resultsCountEl.textContent = `${items.length} ${items.length === 1 ? 'program' : 'programs'}${filtered ? ' matching' : ''}`;
      if (items.length === 0) {
        cardsEl.innerHTML = emptyBlock(
          `<p>No programs match those filters.</p>
           <button type="button" class="btn-outline btn-xs" data-clear-empty>Clear filters</button>`,
        );
      } else {
        cardsEl.innerHTML = items.map(programCardHtml).join('');
      }
      liveStatus.textContent = `${items.length} programs shown.`;
      syncUrl();
    };

    searchInput.addEventListener('input', (event) => {
      query = event.currentTarget.value;
      renderItems();
    });
    chipsEl.addEventListener('click', (event) => {
      const chip = event.target.closest('[data-discipline]');
      if (!chip) return;
      discipline = chip.dataset.discipline || '';
      for (const el of chipsEl.querySelectorAll('[data-discipline]')) {
        const active = el === chip;
        el.classList.toggle('active', active);
        el.setAttribute('aria-pressed', String(active));
      }
      renderItems();
    });
    const clearFilters = () => {
      query = '';
      discipline = '';
      searchInput.value = '';
      for (const el of chipsEl.querySelectorAll('[data-discipline]')) {
        const active = el.dataset.discipline === '';
        el.classList.toggle('active', active);
        el.setAttribute('aria-pressed', String(active));
      }
      renderItems();
    };
    clearBtn.addEventListener('click', clearFilters);
    cardsEl.addEventListener('click', (event) => {
      if (event.target.closest('[data-clear-empty]')) {
        clearFilters();
        return;
      }
      if (event.target.closest('a, button, input, select')) return;
      const card = event.target.closest('[data-href]');
      if (card) ctx.navigate(card.dataset.href);
    });
    root.querySelector('[data-export-corrections]')?.addEventListener('click', () => downloadCorrections());
    renderItems();
  };

  const renderProgram = () => {
    const version = (program.versions || []).find((item) => item.id === program.latest_version_id) || program.versions?.[0];
    const terms = version?.terms || [];
    const cmo = version?.cmo || {};
    const changesFor = (termIndex, courseIndex, course) => {
      const correction = correctionFor(program.slug, version.id, termIndex, courseIndex);
      return correction ? { ...course, ...Object.fromEntries(Object.entries(correction.changes || {}).map(([key, value]) => [key, value.to])) } : course;
    };
    const termHtml = terms.map((term, termIndex) => {
      const cols = version.columns || program.columns || [];
      const rows = (term.courses || []).map((original, courseIndex) => {
        const course = changesFor(termIndex, courseIndex, original);
        const correction = correctionFor(program.slug, version.id, termIndex, courseIndex);
        return `<tr class="${correction ? 'curriculum-row-edited' : ''}">
          ${cols.map((column) => `<td>${escapeHtml(course[column.key] ?? '—')}${correction?.changes?.[column.key] ? '<span class="correction-mark">draft</span>' : ''}</td>`).join('')}
          <td><button type="button" class="btn-quiet curriculum-edit-button" data-edit-term="${termIndex}" data-edit-course="${courseIndex}">${correction ? 'Edit note' : 'Suggest edit'}</button></td>
        </tr>`;
      }).join('');
      return `<section class="curriculum-term">
        <h3>${escapeHtml(term.year_label || `Year ${term.year}`)} · ${escapeHtml(term.term_label || `Semester ${term.semester}`)} <span>${(term.courses || []).length} courses${term.page ? ` · source page ${escapeHtml(term.page)}` : ''}</span></h3>
        <div class="table-wrap"><table class="curriculum-table"><thead><tr>${cols.map((column) => `<th>${escapeHtml(column.label)}</th>`).join('')}<th>Review</th></tr></thead><tbody>${rows}</tbody></table></div>
      </section>`;
    }).join('');
    root.innerHTML = `
      <section class="wrap section-pad curriculum-detail">
        <a class="text-link-strong" href="${routeHref('curricula')}">← All programs</a>
        <header class="curriculum-detail-head">
          <h1 class="display">${escapeHtml(program.name)}</h1>
          <p class="lede">${escapeHtml(cmo.reference || 'No CMO reference in the current extraction')}</p>
          ${program.status === 'extracted' ? `<p class="curriculum-scope">${escapeHtml(version?.effective_ay || version?.effective_ay_note || 'Effective year not stated')} · ${escapeHtml(version?.stats?.course_count ?? program.course_count ?? 0)} course rows · extracted from pages ${escapeHtml(version?.source?.pages || 'not recorded')}</p>` : `<p class="curriculum-scope">${escapeHtml(program.note || 'No PSG curriculum has been extracted for this program.')}</p>`}
          <div class="curriculum-tools inline-tools">
            ${cmo.source_url ? `<a class="btn-outline" href="${escapeHtml(cmo.source_url)}" target="_blank" rel="noopener noreferrer">Open CHED source PDF</a>` : ''}
            ${cmo.kurso_url ? `<a class="text-link-strong" href="${escapeHtml(cmo.kurso_url)}">Find this CMO in Kurso →</a>` : ''}
            <button class="btn-quiet" type="button" data-export-corrections>Download correction notes (${corrections.length})</button>
          </div>
        </header>
        ${terms.length ? termHtml : '<p class="empty-block">This program is listed for tracking but has no extracted curriculum rows yet.</p>'}
        <section class="correction-editor" data-editor hidden></section>
        <p class="curriculum-disclaimer">Rows are OCR or text extracted and can contain source typos or extraction mistakes. Compare changes with the linked CHED PDF. Saved corrections are shared across Kurso.</p>
      </section>`;
    root.querySelector('[data-export-corrections]')?.addEventListener('click', () => downloadCorrections());
    root.querySelectorAll('[data-edit-term]').forEach((button) => button.addEventListener('click', () => {
      const termIndex = Number(button.dataset.editTerm);
      const courseIndex = Number(button.dataset.editCourse);
      const term = terms[termIndex];
      const original = term.courses[courseIndex];
      const saved = correctionFor(program.slug, version.id, termIndex, courseIndex);
      openEditor({ version, term, termIndex, courseIndex, original, saved });
    }));
  };

  const openEditor = ({ version, term, termIndex, courseIndex, original, saved }) => {
    const editor = root.querySelector('[data-editor]');
    const fields = (version.columns || program.columns || []).filter((column) => EDITABLE_FIELDS.has(column.key));
    const values = saved ? { ...original, ...Object.fromEntries(Object.entries(saved.changes || {}).map(([key, change]) => [key, change.to])) } : original;
    editor.hidden = false;
    editor.innerHTML = `<h2>Suggest a correction</h2>
      <p>Check the source PDF first. Saving updates the shared curriculum correction for this row.</p>
      <form data-correction-form>
        <div class="correction-fields">${fields.map((field) => `<label>${escapeHtml(field.label)}<input name="${escapeHtml(field.key)}" ${NUMERIC_FIELDS.has(field.key) ? 'inputmode="decimal"' : ''} value="${escapeHtml(values[field.key] ?? '')}"></label>`).join('')}</div>
        <label class="correction-reason">Why should this change?<textarea name="reason" required>${escapeHtml(saved?.reason || '')}</textarea></label>
        <label class="correction-password">Editor password<input type="password" name="password" autocomplete="current-password" required></label>
        <p class="muted-sm">${escapeHtml(version.cmo?.reference || '')} · ${escapeHtml(term.term_label || '')}${term.page ? ` · page ${escapeHtml(term.page)}` : ''}</p>
        <div class="inline-tools"><button class="btn-primary" type="submit">Save correction</button><button class="btn-quiet" type="button" data-cancel-edit>Cancel</button>${saved ? '<button class="btn-quiet" type="button" data-remove-edit>Remove correction</button>' : ''}</div>
        <p class="form-message" role="status" data-form-message></p>
      </form>`;
    editor.querySelector('[data-cancel-edit]')?.addEventListener('click', () => { editor.hidden = true; });
    editor.querySelector('[data-remove-edit]')?.addEventListener('click', () => {
      void deleteCorrection(saved, editor.querySelector('[name="password"]')?.value || '', editor.querySelector('[data-form-message]'));
    });
    editor.querySelector('[data-correction-form]')?.addEventListener('submit', (event) => {
      event.preventDefault();
      const form = new FormData(event.currentTarget);
      const changes = {};
      for (const field of fields) {
        const raw = String(form.get(field.key) || '');
        const next = NUMERIC_FIELDS.has(field.key) ? safeNumber(raw) : raw.trim();
        if (next === undefined) {
          editor.querySelector('[data-form-message]').textContent = `${field.label} must be a number or blank.`;
          return;
        }
        if (next !== (original[field.key] ?? (NUMERIC_FIELDS.has(field.key) ? null : ''))) {
          changes[field.key] = { from: original[field.key] ?? null, to: next };
        }
      }
      if (!Object.keys(changes).length) {
        editor.querySelector('[data-form-message]').textContent = 'No values changed. Edit a field before saving.';
        return;
      }
      const note = {
        program_slug: program.slug,
        version_id: version.id,
        cmo_reference: version.cmo?.reference || '',
        term_index: termIndex,
        term_label: term.term_label || '',
        course_index: courseIndex,
        page: original.page ?? term.page ?? null,
        original_title: original.title || '',
        changes,
        reason: String(form.get('reason') || '').trim(),
      };
      void saveCorrection(note, String(form.get('password') || ''), editor.querySelector('[data-form-message]'));
    });
  };

  const saveCorrection = async (note, password, messageEl) => {
    if (!password) {
      messageEl.textContent = 'Enter the editor password to save this correction.';
      return;
    }
    try {
      const response = await fetch('/api/v1/curricula/edits', {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${password}` },
        body: JSON.stringify(note),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.error?.message || `Save failed (${response.status}).`);
      corrections = corrections.filter((item) => correctionKey(item) !== correctionKey(note));
      corrections.push(payload.data || note);
      renderProgram();
    } catch (error) {
      messageEl.textContent = error.message;
    }
  };

  const deleteCorrection = async (item, password, messageEl) => {
    if (!password) {
      messageEl.textContent = 'Enter the editor password to remove this correction.';
      return;
    }
    try {
      const response = await fetch(`/api/v1/curricula/edits/${encodeURIComponent(correctionKey(item))}`, {
        method: 'DELETE', headers: { authorization: `Bearer ${password}` },
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.error?.message || `Remove failed (${response.status}).`);
      corrections = corrections.filter((entry) => correctionKey(entry) !== correctionKey(item));
      renderProgram();
    } catch (error) {
      messageEl.textContent = error.message;
    }
  };

  const downloadCorrections = () => {
    const blob = new Blob([`${JSON.stringify(correctionFile(corrections), null, 2)}\n`], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'kurso-curriculum-correction-notes.json';
    link.click();
    URL.revokeObjectURL(url);
  };

  void load();
  return () => {};
}
