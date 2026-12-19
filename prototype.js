/* =========================================================
   ECOTRACK UG — INTERACTIVE PROTOTYPE ENGINE
   Shared state across Resident / USSD / Collector / Admin.
   All AI and emissions logic here is SIMULATED.
   ========================================================= */

(function () {
  'use strict';

  const $  = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const esc = s => String(s).replace(/[&<>"']/g, c =>
    ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]));

  /* ---------- Reference data ---------- */

  const STREAMS = {
    organics:    { label: 'Organics' },
    recyclables: { label: 'Recyclables' },
    residual:    { label: 'Residual' },
    ewaste:      { label: 'E-waste' }
  };

  const STAGES = ['declared', 'verified', 'disposed', 'impact'];
  const STAGE_LABEL = {
    declared: 'Declared',
    verified: 'Verified at pickup',
    disposed: 'Confirmed at disposal',
    impact:   'Impact posted'
  };

  const ZONES = {
    'Central':  { x:  0.0, y:  0.0 },
    'Nakawa':   { x:  3.2, y:  0.8 },
    'Rubaga':   { x: -2.4, y: -0.6 },
    'Makindye': { x:  1.2, y: -2.8 },
    'Kawempe':  { x: -0.8, y:  3.4 },
    'Lubaga':   { x: -3.0, y:  1.6 }
  };

  const DUMPSITES = ['Kireka', 'Ngetta', 'Kyanika'];

  // Deterministic sample classifications for the demo
  const SAMPLES = {
    food:    { label: 'Food scraps',    stream: 'organics',    mass: 4.2,
               dist: { organics: .94, recyclables: .04, residual: .02 } },
    plastic: { label: 'Plastic bottles',stream: 'recyclables', mass: 2.1,
               dist: { organics: .03, recyclables: .95, residual: .02 } },
    mixed:   { label: 'Mixed bag',      stream: 'residual',    mass: 3.8,
               dist: { organics: .46, recyclables: .31, residual: .23 } }
  };

  const CONFIDENCE_THRESHOLD = 0.75;

  // Illustrative diversion factors — NOT validated emission factors
  const COMPOST_FACTOR = 0.45; // kg CO2e avoided per kg organics diverted
  const RECYCLE_FACTOR = 1.20; // kg CO2e avoided per kg recyclables diverted

  /* ---------- Seed records ---------- */

  function seed() {
    return [
      { id:'ET-04801', zone:'Nakawa',  stream:'organics',    declaredKg:4.2,
        verifiedKg:4.0, verifiedStream:'organics', confidence:.94,
        channel:'USSD', stage:'impact', dumpsite:'Kireka', time:'06:42', resolved:false, resolvedCodes:[] },

      { id:'ET-04802', zone:'Rubaga',  stream:'recyclables', declaredKg:2.1,
        verifiedKg:2.0, verifiedStream:'recyclables', confidence:.96,
        channel:'Web', stage:'impact', dumpsite:'Ngetta', time:'07:05', resolved:false, resolvedCodes:[] },

      { id:'ET-04803', zone:'Makindye',stream:'residual',    declaredKg:6.0,
        verifiedKg:5.8, verifiedStream:'residual', confidence:.88,
        channel:'Web', stage:'disposed', dumpsite:'Kireka', time:'07:20', resolved:false, resolvedCodes:[] },

      { id:'ET-04804', zone:'Kawempe', stream:'organics',    declaredKg:3.5,
        verifiedKg:3.4, verifiedStream:'organics', confidence:.72,
        channel:'USSD', stage:'verified', dumpsite:null, time:'07:40', resolved:false, resolvedCodes:[] },

      { id:'ET-04805', zone:'Central', stream:'recyclables', declaredKg:1.8,
        verifiedKg:null, verifiedStream:null, confidence:null,
        channel:'Web', stage:'declared', dumpsite:null, time:'08:02', resolved:false, resolvedCodes:[] },

      // Deliberate anomaly: verified mass far exceeds declaration
      { id:'ET-04806', zone:'Lubaga',  stream:'organics',    declaredKg:2.4,
        verifiedKg:9.6, verifiedStream:'organics', confidence:.81,
        channel:'USSD', stage:'impact', dumpsite:'Kireka', time:'08:15', resolved:false, resolvedCodes:[] }
    ];
  }

  let records = seed();
  let nextNumber = 4807;
  let selectedSample = null;
  let segregationAware = true;
  let archiveQuery = '';

  const get = id => records.find(r => r.id === id);
  const stageIndex = s => STAGES.indexOf(s);

  /* ---------- Toast ---------- */

  let toastTimer;
  function toast(msg) {
    const el = $('#toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 3200);
  }

  /* ---------- Tabs ---------- */

  function activateRole(role, updateHash = true) {
    $$('.role-tab').forEach(t => {
      const active = t.dataset.role === role;
      t.setAttribute('aria-selected', String(active));
      t.tabIndex = active ? 0 : -1;
    });
    $$('.role-panel').forEach(p => {
      const active = p.id === 'panel-' + role;
      p.classList.toggle('active', active);
      p.hidden = !active;
      p.setAttribute('aria-hidden', String(!active));
      p.tabIndex = active ? 0 : -1;
    });
    if (updateHash) {
      if (location.hash !== '#' + role) {
        try { history.pushState({ role }, '', '#' + role); } catch (_) {}
      }
    }
    requestAnimationFrame(() => {
      const panel = $('#panel-' + role);
      if (panel) panel.focus({ preventScroll: true });
    });
  }

  $$('.role-tab').forEach(tab => {
    tab.addEventListener('click', () => activateRole(tab.dataset.role));
    tab.addEventListener('keydown', e => {
      const tabs = $$('.role-tab');
      const i = tabs.indexOf(tab);
      let target = null;
      if (e.key === 'ArrowRight') target = tabs[(i + 1) % tabs.length];
      if (e.key === 'ArrowLeft')  target = tabs[(i - 1 + tabs.length) % tabs.length];
      if (target) { e.preventDefault(); target.focus(); target.click(); }
    });

    function syncRoleFromHash() {
      const role = location.hash.replace('#', '');
      if (['resident','ussd','collector','admin'].includes(role)) {
        activateRole(role, false);
      }
    }
    window.addEventListener('hashchange', syncRoleFromHash);
    window.addEventListener('popstate', syncRoleFromHash);
  });

  /* ---------- Resident: CNN simulation ---------- */

  function renderCNN() {
    const box = $('#cnn-result');
    const state = $('#cnn-state');
    const body = $('#cnn-body');

    if (!selectedSample) {
      box.classList.remove('filled');
      state.textContent = 'Not run';
      state.style.color = 'var(--muted)';
      body.innerHTML = 'Select a sample above, or declare without a photo. ' +
        'USSD users take this same path without any image.';
      return;
    }

    const s = SAMPLES[selectedSample];
    const top = Object.entries(s.dist).sort((a,b) => b[1]-a[1])[0];
    const confident = top[1] >= CONFIDENCE_THRESHOLD;

    box.classList.add('filled');
    state.textContent = confident ? 'Auto-verifiable' : 'Review required';
    state.style.color = confident ? 'var(--g-700)' : 'var(--warn)';

    body.innerHTML =
      Object.entries(s.dist).map(([k,v]) => `
        <div class="conf-row">
          <span>${STREAMS[k].label}</span>
          <div class="conf-track"><div class="conf-fill" style="width:${v*100}%"></div></div>
          <span class="pct">${Math.round(v*100)}%</span>
        </div>`).join('') +
      `<div class="notice ${confident ? '' : 'warn'}" style="margin-top:.8rem;padding:.7rem .9rem;font-size:.76rem">
         <span class="n-icon">${confident ? '✓' : '!'}</span>
         <span>${confident
           ? 'Confidence above threshold. Collector will re-verify at pickup.'
           : 'Below the 75% threshold. This record will be flagged for human review.'}</span>
       </div>`;

    $('#r-stream').value = s.stream;
    $('#r-mass').value = s.mass;
  }

  $$('.sample-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      selectedSample = selectedSample === btn.dataset.sample ? null : btn.dataset.sample;
      $$('.sample-btn').forEach(b => {
        const active = b.dataset.sample === selectedSample;
        b.classList.toggle('selected', active);
        b.setAttribute('aria-pressed', String(active));
      });
      renderCNN();
    });
  });

  /* ---------- Resident: declaration ---------- */

  $('#declare-form').addEventListener('submit', e => {
    e.preventDefault();
    const mass = parseFloat($('#r-mass').value);
    if (!Number.isFinite(mass) || mass <= 0) {
      toast('Please enter a valid mass greater than zero.');
      return;
    }

    const sample = selectedSample ? SAMPLES[selectedSample] : null;
    const record = {
      id: 'ET-' + nextNumber++,
      zone: $('#r-zone').value,
      stream: $('#r-stream').value,
      declaredKg: Math.round(mass * 10) / 10,
      verifiedKg: null,
      verifiedStream: null,
      confidence: sample ? Math.max(...Object.values(sample.dist)) : null,
      channel: 'Web',
      stage: 'declared',
      dumpsite: null,
      time: new Date().toLocaleTimeString('en-GB', { hour:'2-digit', minute:'2-digit' }),
      resolved: false,
      resolvedCodes: []
    };

    records.push(record);
    renderAll();

    $('#declare-receipt').innerHTML = `
      <div class="notice" style="margin-top:1.2rem">
        <span class="n-icon">✓</span>
        <span><strong>Declared · ${esc(record.id)}</strong><br>
        ${esc(STREAMS[record.stream].label)} · ${record.declaredKg} kg · ${esc(record.zone)}.
        Now open the <strong>Collector</strong> view to verify this pickup.</span>
      </div>`;

    toast(`${record.id} declared. It's now in the collector's queue.`);
  });

  /* ---------- Anomaly detection (Layer 03) ---------- */

  function anomaliesFor(r) {
    const out = [];

    if (r.verifiedKg && r.declaredKg > 0 &&
        Math.abs(r.verifiedKg - r.declaredKg) / r.declaredKg > 0.25) {
      out.push({
        code: 'MASS_MISMATCH', severity: 'high',
        title: 'Mass discrepancy',
        text: `Declared ${r.declaredKg} kg, verified ${r.verifiedKg} kg — ` +
              `${Math.round(Math.abs(r.verifiedKg - r.declaredKg) / r.declaredKg * 100)}% variance.`
      });
    }

    if (r.verifiedStream && r.verifiedStream !== r.stream) {
      out.push({
        code: 'STREAM_MISMATCH', severity: 'high',
        title: 'Segregation mismatch',
        text: `Declared ${STREAMS[r.stream].label}, AI detected ${STREAMS[r.verifiedStream].label}.`
      });
    }

    if (r.confidence !== null && r.confidence < CONFIDENCE_THRESHOLD) {
      out.push({
        code: 'LOW_CONFIDENCE', severity: 'medium',
        title: 'Low classification confidence',
        text: `${Math.round(r.confidence * 100)}% confidence — below the 75% review threshold.`
      });
    }

    if (r.stage === 'verified') {
      out.push({
        code: 'OPEN_CUSTODY', severity: 'medium',
        title: 'Unclosed custody chain',
        text: 'Collected but no disposal receipt confirmed. Climate accounting is blocked.'
      });
    }

    return out;
  }

  /* ---------- Climate accounting (Layer 04) ---------- */

  function readParams() {
    const num = id => {
      const v = parseFloat($(id).value);
      if (!Number.isFinite(v)) return 0;
      if (id === '#p-gwp') return Math.max(1, v);
      return Math.min(1, Math.max(0, v));
    };
    return {
      orgfrac: num('#p-orgfrac'),
      doc:     num('#p-doc'),
      docf:    num('#p-docf'),
      mcf:     num('#p-mcf'),
      fod:     num('#p-fod'),
      gwp:     num('#p-gwp')
    };
  }

  function climate() {
    const p = readParams();
    const settled = records.filter(r => r.stage === 'disposed' || r.stage === 'impact');

    let residual = 0, organics = 0, recyclables = 0, ewaste = 0;

    settled.forEach(r => {
      const m = r.verifiedKg ?? r.declaredKg;
      const s = r.verifiedStream || r.stream;
      if (s === 'residual')        residual   += m;
      else if (s === 'organics')   organics   += m;
      else if (s === 'recyclables')recyclables+= m;
      else                         ewaste     += m;
    });

    const ch4 = residual * p.orgfrac * p.doc * p.docf * p.mcf * p.fod * (16 / 12);
    const dumpCO2e = ch4 * p.gwp;
    const compostCredit = organics * COMPOST_FACTOR;
    const recycleCredit = recyclables * RECYCLE_FACTOR;
    const avoided = compostCredit + recycleCredit;

    return {
      residual, organics, recyclables, ewaste,
      ch4, dumpCO2e, compostCredit, recycleCredit, avoided,
      net: avoided - dumpCO2e,
      settledCount: settled.length
    };
  }

  // Block accounting on records with unresolved high-severity anomalies
  function eligibleForAccounting(r) {
    const resolvedCodes = r.resolvedCodes || (r.resolved ? anomaliesFor(r).map(a => a.code) : []);
    return !anomaliesFor(r).some(a =>
      a.severity === 'high' && !resolvedCodes.includes(a.code));
  }

  function runAccounting() {
    const pending = records.filter(r => r.stage === 'disposed');
    if (!pending.length) {
      toast('Nothing to account for. Confirm a disposal in the Collector view first.');
      return;
    }

    let posted = 0, blocked = 0;
    pending.forEach(r => {
      if (eligibleForAccounting(r)) { r.stage = 'impact'; posted++; }
      else blocked++;
    });

    renderAll();
    toast(blocked
      ? `${posted} record(s) posted. ${blocked} blocked by unresolved anomalies.`
      : `${posted} record(s) posted to the climate ledger.`);
  }

  /* ---------- Render: loop rail ---------- */

  function renderRail() {
    STAGES.forEach(s => {
      const el = $('#count-' + s);
      if (el) el.textContent = records.filter(r => r.stage === s).length;
    });
  }

  /* ---------- Render: resident ledger ---------- */

  function ledgerRow(r, showStage = true) {
    const c = climateForRecord(r);
    return `
      <div class="ledger-row">
        <div>
          <div class="lid">${esc(r.id)}</div>
          <div class="lmeta">${esc(r.zone)} · ${esc(STREAMS[r.stream].label)} · ${r.declaredKg} kg · ${esc(r.channel)}</div>
        </div>
        <div class="lright">
          ${showStage ? `<span class="stage-badge stage-${r.stage}">${STAGE_LABEL[r.stage]}</span>` : ''}
          ${c !== null ? `<span class="limpact">${c >= 0 ? '−' : '+'}${Math.abs(c).toFixed(2)} kg</span>` : ''}
        </div>
      </div>`;
  }

  function climateForRecord(r) {
    if (r.stage !== 'impact') return null;
    const m = r.verifiedKg ?? r.declaredKg;
    const s = r.verifiedStream || r.stream;
    if (s === 'organics') return m * COMPOST_FACTOR;
    if (s === 'recyclables') return m * RECYCLE_FACTOR;
    if (s === 'residual') {
      const p = readParams();
      return -(m * p.orgfrac * p.doc * p.docf * p.mcf * p.fod * (16/12) * p.gwp);
    }
    return 0; // e-waste: separate handling, excluded from FOD
  }

  function renderResident() {
    // Prototype treats all records as "my" records for demonstration
    const mine = [...records].reverse();
    $('#resident-ledger').innerHTML = mine.length
      ? mine.map(r => ledgerRow(r)).join('')
      : '<div class="empty">No declarations yet.</div>';

    const total = mine.reduce((sum, r) => sum + (climateForRecord(r) || 0), 0);
    $('#my-impact-total').textContent =
      `${total >= 0 ? '−' : '+'}${Math.abs(total).toFixed(2)} kg CO₂e`;
  }

  /* ---------- Render: collector ---------- */

  function nnRoute(ids) {
    let remaining = [...ids];
    let prev = { x: 0, y: 0 };
    let order = [], dist = 0;

    while (remaining.length) {
      let bestIdx = 0, bestD = Infinity;
      remaining.forEach((id, i) => {
        const r = get(id);
        if (!r) return;
        const z = ZONES[r.zone] || ZONES['Central'];
        const d = Math.hypot(z.x - prev.x, z.y - prev.y);
        if (d < bestD) { bestD = d; bestIdx = i; }
      });
      const id = remaining.splice(bestIdx, 1)[0];
      const r = get(id);
      const z = ZONES[r.zone] || ZONES['Central'];
      dist += bestD;
      prev = z;
      order.push(r);
    }
    dist += Math.hypot(prev.x, prev.y); // return to depot
    return { order, dist };
  }

  function buildRoute() {
    const pending = records.filter(r => r.stage === 'declared');

    if (!segregationAware) {
      const trip = nnRoute(pending.map(r => r.id));
      return { trips: [{ stream: null, ...trip }], dist: trip.dist };
    }

    const trips = Object.keys(STREAMS).map(stream => ({
      stream,
      ...nnRoute(pending.filter(r => r.stream === stream).map(r => r.id))
    })).filter(t => t.order.length);

    return { trips, dist: trips.reduce((s, t) => s + t.dist, 0) };
  }

  function renderCollector() {
    const route = buildRoute();
    const pending = records.filter(r => r.stage === 'declared');
    const awaiting = records.filter(r => r.stage === 'verified');

    $('#seg-toggle').setAttribute('aria-pressed', String(segregationAware));

    $('#route-metrics').innerHTML = `
      <div><strong>${route.dist.toFixed(1)}</strong><span>model km</span></div>
      <div><strong>${route.trips.length}</strong><span>${segregationAware ? 'stream-separated trips' : 'mixed trip'}</span></div>
      <div><strong>${pending.length}</strong><span>pending stops</span></div>`;

    $('#route-list').innerHTML = route.trips.length
      ? route.trips.map(trip => `
          ${trip.stream ? `<div class="route-trip-label">Trip · ${STREAMS[trip.stream].label}</div>` : '<div class="route-trip-label">Single mixed route</div>'}
          ${trip.order.map((r, i) => `
            <div class="route-stop">
              <span class="stop-n">${String(i + 1).padStart(2,'0')}</span>
              <span class="stop-zone">${esc(r.zone)}</span>
              <span class="mono" style="font-size:.72rem;color:var(--muted)">${esc(r.id)}</span>
              <span class="stop-meta">${r.declaredKg} kg</span>
            </div>`).join('')}`
        ).join('')
      : '<div class="empty"><div class="empty-icon">✓</div>Route clear. Declare a record from the Resident or USSD view.</div>';

    $('#pickup-count').textContent = `${pending.length} pending`;
    $('#pickup-queue').innerHTML = pending.length
      ? pending.map(r => `
          <div class="queue-item">
            <div class="queue-top">
              <span class="qid">${esc(r.id)}</span>
              <span class="pill pill-neutral">${esc(r.channel)}</span>
            </div>
            <div class="queue-detail">
              <strong>${esc(r.zone)}</strong> · ${esc(STREAMS[r.stream].label)} ·
              ${r.declaredKg} kg declared<br>
              ${r.confidence === null
                ? 'No image supplied — self-declared. Verify physically at pickup.'
                : `Resident CNN confidence: ${Math.round(r.confidence * 100)}%`}
            </div>
            <button type="button" class="btn btn-primary btn-sm" data-action="verify" data-id="${r.id}">
              Verify &amp; collect →
            </button>
          </div>`).join('')
      : '<div class="empty"><div class="empty-icon">✓</div>No pickups waiting.</div>';

    $('#dispose-count').textContent = `${awaiting.length} awaiting`;
    $('#dispose-queue').innerHTML = awaiting.length
      ? awaiting.map(r => `
          <div class="queue-item">
            <div class="queue-top">
              <span class="qid">${esc(r.id)}</span>
              <span class="pill pill-clay">Chain open</span>
            </div>
            <div class="queue-detail">
              Verified ${r.verifiedKg} kg ·
              ${esc(STREAMS[r.verifiedStream || r.stream].label)}
              ${r.confidence < CONFIDENCE_THRESHOLD ? ' · <strong style="color:var(--warn)">low confidence</strong>' : ''}
            </div>
            <div class="queue-actions">
              <select data-dispose-site="${r.id}" aria-label="Disposal point for ${r.id}">
                ${DUMPSITES.map(d => `<option>${d}</option>`).join('')}
              </select>
              <button type="button" class="btn btn-outline btn-sm" data-action="dispose" data-id="${r.id}">
                Confirm disposal
              </button>
            </div>
          </div>`).join('')
      : '<div class="empty"><div class="empty-icon">✓</div>No collections awaiting disposal.</div>';
  }

  function verifyRecord(id) {
    const r = get(id);
    if (!r || r.stage !== 'declared') return;

    // Simulated collector-side CNN observation
    const sampleKey = Object.keys(SAMPLES).find(k => SAMPLES[k].stream === r.stream);
    const sample = sampleKey ? SAMPLES[sampleKey] : null;

    r.confidence = sample ? Math.max(...Object.values(sample.dist)) : 0.90;
    r.verifiedStream = sample ? sample.stream : r.stream;
    r.verifiedKg = Math.round(r.declaredKg * 0.97 * 10) / 10;
    r.stage = 'verified';

    renderAll();

    const flags = anomaliesFor(r);
    toast(flags.length
      ? `${id} collected. ${flags.length} exception(s) raised for review.`
      : `${id} verified at pickup. Chain now awaits disposal.`);
  }

  function disposeRecord(id) {
    const r = get(id);
    if (!r || r.stage !== 'verified') return;

    const select = $(`[data-dispose-site="${id}"]`);
    r.dumpsite = select ? select.value : DUMPSITES[0];
    r.stage = 'disposed';

    renderAll();
    toast(`${id} confirmed at ${r.dumpsite}. Run climate accounting in the Admin view.`);
  }

  /* ---------- Render: admin ---------- */

  function renderAdmin() {
    const total = records.length;
    const verified = records.filter(r => r.verifiedKg !== null).length;
    const disposed = records.filter(r => stageIndex(r.stage) >= 2).length;
    const c = climate();

    $('#admin-kpis').innerHTML = `
      <div class="kpi"><div class="k-label">Records in loop</div><div class="k-value">${total}</div><div class="k-note">All divisions</div></div>
      <div class="kpi"><div class="k-label">Verified at pickup</div><div class="k-value">${total ? Math.round(verified/total*100) : 0}%</div><div class="k-note">${verified} of ${total} records</div></div>
      <div class="kpi"><div class="k-label">Disposal confirmed</div><div class="k-value">${total ? Math.round(disposed/total*100) : 0}%</div><div class="k-note">${disposed} closed custody chains</div></div>
      <div class="kpi"><div class="k-label">Net CO₂e estimate</div><div class="k-value">${c.net.toFixed(1)}</div><div class="k-note">kg · modelled, provisional</div></div>`;

    // Anomalies
    const allFlags = [];
    records.forEach(r => {
      anomaliesFor(r).forEach(a => allFlags.push({ r, a }));
    });

    const unresolved = allFlags.filter(({r,a}) =>
      !(r.resolvedCodes || []).includes(a.code));
    $('#anomaly-count').textContent = `${unresolved.length} flags`;

    $('#anomaly-list').innerHTML = allFlags.length
      ? allFlags.map(({ r, a }) => `
          <div class="anomaly-item ${(r.resolvedCodes || []).includes(a.code) ? 'resolved' : ''}">
            <span class="pill ${a.severity === 'high' ? 'pill-danger' : 'pill-warn'}">${a.severity}</span>
            <div>
              <div class="anomaly-text">
                <strong>${esc(a.title)} · ${esc(r.id)}</strong>
                ${esc(a.text)}
              </div>
              <div class="anomaly-code">${a.code} · ${esc(r.zone)}</div>
            </div>
            ${(r.resolvedCodes || []).includes(a.code)
              ? '<span class="pill">Resolved</span>'
              : `<button type="button" class="btn btn-outline btn-sm" data-action="resolve" data-id="${r.id}" data-code="${a.code}">Resolve</button>`}
          </div>`).join('')
      : '<div class="empty"><div class="empty-icon">✓</div>No anomalies. The chain is clean.</div>';

    // Archive
    const q = archiveQuery.trim().toLowerCase();
    const filtered = records.filter(r =>
      !q || [r.id, r.zone, r.stream, r.channel, r.stage, r.dumpsite || '']
        .join(' ').toLowerCase().includes(q));

    $('#archive-ledger').innerHTML = filtered.length
      ? filtered.map(r => ledgerRow(r)).join('')
      : '<div class="empty">No records match your search.</div>';
    const archiveStatus = $('#archive-status');
    if (archiveStatus) {
      archiveStatus.textContent = `${filtered.length} ${filtered.length === 1 ? 'record' : 'records'} found`;
    }

    renderClimate();
  }

  function renderClimate() {
    const c = climate();
    $('#climate-output').innerHTML = `
      <div class="climate-line"><span>Disposal-confirmed records</span><b>${c.settledCount}</b></div>
      <div class="climate-line"><span>Residual to dumpsite</span><b>${c.residual.toFixed(1)} kg</b></div>
      <div class="climate-line"><span>Organics diverted</span><b>${c.organics.toFixed(1)} kg</b></div>
      <div class="climate-line"><span>Recyclables diverted</span><b>${c.recyclables.toFixed(1)} kg</b></div>
      <div class="climate-line"><span>E-waste (separate handling)</span><b>${c.ewaste.toFixed(1)} kg</b></div>
      <div class="climate-line" style="margin-top:.6rem;border-top:1px solid rgba(255,255,255,.12);padding-top:.8rem">
        <span>Projected CH₄ (FOD)</span><b>${c.ch4.toFixed(3)} kg</b></div>
      <div class="climate-line"><span>Dumpsite CO₂e</span><b>${c.dumpCO2e.toFixed(2)} kg</b></div>
      <div class="climate-line"><span>Diversion credit</span><b>−${c.avoided.toFixed(2)} kg</b></div>
      <div class="climate-line total"><span>Net modelled impact</span><b>${c.net >= 0 ? '−' : '+'}${Math.abs(c.net).toFixed(2)} kg</b></div>`;
  }

  /* ---------- Render all ---------- */

  function renderAll() {
    renderRail();
    renderResident();
    renderCollector();
    renderAdmin();
    $('#pickup-queue')?.setAttribute('aria-live', 'polite');
    $('#dispose-queue')?.setAttribute('aria-live', 'polite');
    $('#anomaly-list')?.setAttribute('aria-live', 'polite');
  }

  /* ---------- CSV export ---------- */

  function exportCSV() {
    const headers = ['record_id','division','channel','declared_stream','declared_kg',
                     'verified_stream','verified_kg','cnn_confidence','stage',
                     'disposal_point','time','resolved_anomaly_codes'];

    const rows = records.map(r => [
      r.id, r.zone, r.channel, r.stream, r.declaredKg,
      r.verifiedStream || '', r.verifiedKg ?? '',
      r.confidence ?? '', r.stage, r.dumpsite || '', r.time,
      (r.resolvedCodes || []).join(';')
    ]);

    const csv = [headers, ...rows]
      .map(row => row.map(v => `"${String(v).replace(/"/g,'""')}"`).join(','))
      .join('\r\n');

    const blob = new Blob(['\uFEFF' + csv], { type:'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ecotrack-ug-archive-${new Date().toISOString().slice(0,10)}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast('Archive exported as CSV.');
  }

  /* ---------- USSD state machine ---------- */

  const USSD_ZONES = Object.keys(ZONES);
  const USSD_STREAMS = Object.keys(STREAMS);

  let ussd = { screen: 'menu', draft: {}, ended: false };

  function ussdMenu() {
    return `EcoTrack UG
Kampala waste, verified.

1 Declare waste
2 Track a record
3 My impact
0 End session

Reply with a number.`;
  }

  function ussdRender() {
    let text = '';

    switch (ussd.screen) {
      case 'menu':
        text = ussdMenu();
        break;

      case 'zone':
        text = 'Select your division:\n\n' +
          USSD_ZONES.map((z,i) => `${i+1} ${z}`).join('\n') +
          '\n\n0 Back';
        break;

      case 'stream':
        text = `Division: ${ussd.draft.zone}\n\nSelect waste type:\n\n` +
          USSD_STREAMS.map((s,i) => `${i+1} ${STREAMS[s].label}`).join('\n') +
          '\n\n0 Back';
        break;

      case 'mass':
        text = `Division: ${ussd.draft.zone}\nType: ${STREAMS[ussd.draft.stream].label}\n\n` +
          'Enter estimated mass in kg\n(e.g. 4 or 4.5)\n\n0 Back';
        break;

      case 'confirm':
        text = `Confirm declaration:\n\n` +
          `${ussd.draft.zone}\n${STREAMS[ussd.draft.stream].label}\n${ussd.draft.mass} kg\n\n` +
          '1 Confirm\n2 Cancel';
        break;

      case 'done':
        text = `DECLARATION RECEIVED\n\nReference:\n${ussd.draft.id}\n\n` +
          `Collector will verify at pickup.\nReply 2 to track this record.\n\n0 Main menu`;
        break;

      case 'track':
        text = 'Track a record\n\nEnter record number\n(e.g. 04801 or ET-04801)\n\n0 Back';
        break;

      case 'trackResult':
        text = ussd.draft.result;
        break;

      case 'impact':
        text = ussd.draft.result;
        break;

      case 'error':
        text = `${ussd.draft.message}\n\n0 Back to menu`;
        break;

      case 'ended':
        text = `Session ended.\n\nThank you for helping\nKampala track its waste.\n\n` +
          'Dial *240# to restart.\n(This code is illustrative.)';
        break;
    }

    $('#ussd-screen').textContent = text;
  }

  function ussdLog(who, text) {
    const el = document.createElement('div');
    el.className = 'tx' + (who === 'You' ? ' user' : '');
    el.innerHTML = `<div class="tx-who">${esc(who)}</div><pre>${esc(text)}</pre>`;
    const wrap = $('#ussd-transcript');
    wrap.appendChild(el);
    wrap.scrollTop = wrap.scrollHeight;
  }

  function ussdError(msg) {
    ussd.screen = 'error';
    ussd.draft = { message: msg };
    ussdAfter();
  }

  function ussdAfter() {
    ussdRender();
    ussdLog('EcoTrack', $('#ussd-screen').textContent);
  }

  function ussdSend(raw) {
    const input = String(raw || '').trim();
    if (!input) return;

    ussdLog('You', input);
    const v = input.toLowerCase();

    // Back / cancel from any sub-screen
    if (v === '0' && ussd.screen !== 'menu' && ussd.screen !== 'ended') {
      if (ussd.screen === 'confirm') {
        ussd.draft = {};
      }
      ussd.screen = 'menu';
      ussdAfter();
      return;
    }

    switch (ussd.screen) {

      case 'ended':
        ussd = { screen: 'menu', draft: {}, ended: false };
        ussdAfter();
        break;

      case 'error':
        ussd.screen = 'menu';
        ussdAfter();
        break;

      case 'menu': {
        if (v === '1') { ussd.draft = {}; ussd.screen = 'zone'; }
        else if (v === '2') { ussd.screen = 'track'; }
        else if (v === '3') {
          const total = records.reduce((s,r) => s + (climateForRecord(r) || 0), 0);
          const closed = records.filter(r => r.stage === 'impact').length;
          ussd.draft = { result:
            `YOUR ECO IMPACT\n\nClosed collections: ${closed}\n` +
            `Modelled CO2e avoided:\n${Math.max(0,total).toFixed(2)} kg\n\n` +
            'Provisional estimate.\nNot a certified offset.\n\n0 Main menu' };
          ussd.screen = 'impact';
        }
        else if (v === '0') { ussd.screen = 'ended'; }
        else { ussdError('Unknown option. Reply 1, 2, 3 or 0.'); return; }
        ussdAfter();
        break;
      }

      case 'zone': {
        if (!/^[1-6]$/.test(v)) {
          ussdError('Please reply 1-6.'); return;
        }
        const i = parseInt(v, 10) - 1;
        ussd.draft.zone = USSD_ZONES[i];
        ussd.screen = 'stream';
        ussdAfter();
        break;
      }

      case 'stream': {
        if (!/^[1-4]$/.test(v)) {
          ussdError('Please reply 1-4.'); return;
        }
        const i = parseInt(v, 10) - 1;
        ussd.draft.stream = USSD_STREAMS[i];
        ussd.screen = 'mass';
        ussdAfter();
        break;
      }

      case 'mass': {
        if (!/^\d+(?:\.\d)?$/.test(v)) {
          ussdError('Enter a mass between 0.1 and 200 kg, for example 4.5.'); return;
        }
        const mass = Number(v);
        if (!Number.isFinite(mass) || mass <= 0 || mass > 200) {
          ussdError('Enter a mass between 0.1 and 200 kg.'); return;
        }
        ussd.draft.mass = Math.round(mass * 10) / 10;
        ussd.screen = 'confirm';
        ussdAfter();
        break;
      }

      case 'confirm': {
        if (v === '2') {
          ussd.draft = {};
          ussd.screen = 'menu';
          ussdAfter();
          break;
        }
        if (v !== '1') { ussdError('Reply 1 to confirm or 2 to cancel.'); return; }

        const record = {
          id: 'ET-' + nextNumber++,
          zone: ussd.draft.zone,
          stream: ussd.draft.stream,
          declaredKg: ussd.draft.mass,
          verifiedKg: null,
          verifiedStream: null,
          confidence: null,           // no image on USSD
          channel: 'USSD',
          stage: 'declared',
          dumpsite: null,
          time: new Date().toLocaleTimeString('en-GB', { hour:'2-digit', minute:'2-digit' }),
          resolved: false,
          resolvedCodes: []
        };
        records.push(record);
        ussd.draft.id = record.id;
        ussd.screen = 'done';
        renderAll();
        ussdAfter();
        toast(`${record.id} declared via USSD. Open the Collector view to verify it.`);
        break;
      }

      case 'track': {
        if (!/^([0-9]+|ET-[0-9]+)$/i.test(v)) {
          ussdError('Record number is required. Example: 04801 or ET-04801.'); return;
        }
        const needle = v.replace(/^et-/, '').replace(/^0+/, '');
        const found = records.find(r =>
          r.id.replace(/^ET-/, '').replace(/^0+/, '') === needle);

        if (!found) { ussdError('Record not found. Check the number.'); return; }

        const idx = stageIndex(found.stage);
        ussd.draft = { result:
          `RECORD ${found.id}\n\n` +
          `${found.zone} · ${STREAMS[found.stream].label}\n` +
          `Declared: ${found.declaredKg} kg\n\n` +
          STAGES.map((s,i) => `${i <= idx ? '[x]' : '[ ]'} ${STAGE_LABEL[s]}`).join('\n') +
          (found.dumpsite ? `\n\nDisposal: ${found.dumpsite}` : '') +
          '\n\n0 Main menu' };
        ussd.screen = 'trackResult';
        ussdAfter();
        break;
      }

      case 'trackResult':
      case 'impact':
        ussd.screen = 'menu';
        ussdAfter();
        break;
    }
  }

  function ussdBack() {
    if (ussd.screen === 'menu') { ussd.screen = 'ended'; }
    else if (ussd.screen === 'ended') { ussd.screen = 'menu'; }
    else { ussd.screen = 'menu'; ussd.draft = {}; }
    ussdLog('You', '← Back');
    ussdAfter();
  }

  /* ---------- Delegated actions ---------- */

  document.addEventListener('click', e => {
    const key = e.target.closest('[data-key]');
    if (key) {
      const input = $('#ussd-input');
      input.value += key.dataset.key;
      input.focus();
      return;
    }

    const btn = e.target.closest('[data-action]');
    if (!btn) return;

    switch (btn.dataset.action) {
      case 'reset':
        if (!window.confirm('Reset the demo and restore all seed records?')) break;
        records = seed();
        nextNumber = 4807;
        selectedSample = null;
        segregationAware = true;
        archiveQuery = '';
        ussd = { screen: 'menu', draft: {}, ended: false };
        $('#archive-search').value = '';
        $('#declare-receipt').innerHTML = '';
        $('#r-zone').value = 'Nakawa';
        $('#r-stream').value = 'organics';
        $('#r-mass').value = '4.2';
        const parameterDefaults = {
          '#p-orgfrac': '0.55', '#p-doc': '0.15', '#p-docf': '0.50',
          '#p-mcf': '0.40', '#p-fod': '0.90', '#p-gwp': '28'
        };
        Object.entries(parameterDefaults).forEach(([id, value]) => {
          $(id).value = value;
        });
        $('#ussd-transcript').innerHTML = '';
        $$('.sample-btn').forEach(b => {
          b.classList.remove('selected');
          b.setAttribute('aria-pressed', 'false');
        });
        renderCNN();
        ussdRender();
        ussdLog('EcoTrack', $('#ussd-screen').textContent);
        renderAll();
        toast('Demo reset to sample data.');
        break;

      case 'verify':
        verifyRecord(btn.dataset.id);
        break;

      case 'dispose':
        disposeRecord(btn.dataset.id);
        break;

      case 'toggle-routing':
        segregationAware = !segregationAware;
        renderCollector();
        toast(segregationAware
          ? 'Segregation-aware routing applied: separate trips per stream.'
          : 'Mixed routing applied: one trip, contamination risk increased.');
        break;

      case 'run-accounting':
        runAccounting();
        break;

      case 'resolve': {
        const r = get(btn.dataset.id);
        if (r) {
          r.resolvedCodes = r.resolvedCodes || [];
          if (btn.dataset.code && !r.resolvedCodes.includes(btn.dataset.code)) {
            r.resolvedCodes.push(btn.dataset.code);
          }
          r.resolved = r.resolvedCodes.length > 0;
          renderAll();
          toast(`${r.id} anomaly ${btn.dataset.code || ''} marked as reviewed.`);
        }
        break;
      }

      case 'export-csv':
        exportCSV();
        break;

      case 'ussd-send':
        ussdSend($('#ussd-input').value);
        $('#ussd-input').value = '';
        break;

      case 'ussd-back':
        ussdBack();
        break;
    }
  });

  $('#ussd-input').addEventListener('keydown', e => {
    if (e.key === 'Enter') {
      e.preventDefault();
      ussdSend(e.target.value);
      e.target.value = '';
    }
  });

  /* ---------- Admin inputs ---------- */

  ['#p-orgfrac','#p-doc','#p-docf','#p-mcf','#p-fod','#p-gwp'].forEach(id => {
    $(id).addEventListener('input', () => {
      $(id).setAttribute('aria-invalid', String(!$(id).checkValidity()));
      if (!$(id).checkValidity()) {
        $(id).setCustomValidity('Enter a value within the parameter range.');
      } else {
        $(id).setCustomValidity('');
      }
      renderClimate();
      renderResident();
    });
  });

  $('#archive-search').addEventListener('input', e => {
    archiveQuery = e.target.value;
    renderAdmin();
  });

  /* ---------- Boot ---------- */

  renderCNN();
  ussdRender();
  ussdLog('EcoTrack', $('#ussd-screen').textContent);
  renderAll();

  const initial = location.hash.replace('#', '');
  activateRole(['resident','ussd','collector','admin'].includes(initial) ? initial : 'resident', false);

})();