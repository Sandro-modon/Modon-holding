window.__MODON_LEAD__ = Object.assign({"siteKey":"0x4AAAAAAFVQrhEaEEJlQGbc","action":"website-lead","projects":{"hudayriyatgolfestates":{"interest":"Hudayriyat Golf Estates","region":"abu_dhabi"},"reemhills":{"interest":"Reem Hills","region":"abu_dhabi"},"muheira":{"interest":"Muheira","region":"abu_dhabi"},"bashayer":{"interest":"Bashayer","region":"abu_dhabi"},"tara":{"interest":"Tara","region":"abu_dhabi"},"alnaseemcommunity":{"interest":"Al Naseem Community","region":"abu_dhabi"},"nawayefvillage":{"interest":"Nawayef Village","region":"abu_dhabi"},"nawayefeast":{"interest":"Nawayef East","region":"abu_dhabi"},"nawayefparkviews":{"interest":"Nawayef Park Views","region":"abu_dhabi"},"wadeemgardens":{"interest":"Wadeem Gardens","region":"abu_dhabi"},"raselhekmaegypt":{"interest":"Ras El Hekma, Egypt","region":"egypt"},"nammosraselhekma":{"interest":"Nammos Ras El Hekma","region":"egypt"},"montageresidencesraselhekma":{"interest":"Montage Residences Ras El Hekma","region":"egypt"},"waterfrontresidencesraselhekma":{"interest":"Waterfront Residences Ras El Hekma","region":"egypt"},"equinox":{"interest":"Equinox","region":"abu_dhabi"},"alnaseem":{"interest":"Al Naseem Community","region":"abu_dhabi"},"tarapark":{"interest":"Tara","region":"abu_dhabi"},"wadeem":{"interest":"Wadeem Gardens","region":"abu_dhabi"},"raselhekma":{"interest":"Ras El Hekma, Egypt","region":"egypt"},"nammos":{"interest":"Nammos Ras El Hekma","region":"egypt"},"montage":{"interest":"Montage Residences Ras El Hekma","region":"egypt"},"montageresidences":{"interest":"Montage Residences Ras El Hekma","region":"egypt"},"waterfrontresidences":{"interest":"Waterfront Residences Ras El Hekma","region":"egypt"},"equinoxresidences":{"interest":"Equinox","region":"abu_dhabi"},"almarkaz":{"interest":"Equinox","region":"abu_dhabi"},"almarkazadgm":{"interest":"Equinox","region":"abu_dhabi"}}}, window.__MODON_LEAD__);
/* Modon website lead forms (Real Estate Form, Contact Us).
   Sends the enquiry to the lead relay, which creates it in Salesforce through Oracle Integration Cloud.
   Nothing is submitted to Webflow Forms. This script shows Webflow's own success and failure blocks
   (.w-form-done, .w-form-fail) itself, the way webflow.js would, so the site's tracking script still sees them:
   the thank-you block (and with it generate_lead) only appears once the relay confirms the lead exists;
   on failure the visitor sees the failure block with the reason, and can try again.
   Loaded only on pages with these forms (Webflow page scripts: Projects, Destinations, Contact Us). The landing page
   comes from the site's attribution hidden field; the session record here is a fallback. Served at <mount>/lead-form.js;
   source: src/client/lead-form.js in modon-holding/modon-cloud-api. */
(function () {
  if (window.modonLead) return;
  var settings = window.__MODON_LEAD__ || {};
  var me = document.currentScript || document.querySelector('script[src*="lead-form.js"]');
  // The relay sits next to this script, unless the page sets __MODON_LEAD__.endpoint (script pasted inline)
  var ENDPOINT = settings.endpoint || new URL('api/lead', me && me.src ? me.src : location.href).href;
  var FORMS = ['Real Estate Form', 'Contact Us'];
  var TIMEOUT_MS = 25000; // the relay gives OIC 18 s
  var CAPTCHA_TIMEOUT_MS = 120000; // time for a visitor to answer a Turnstile check (its tokens last 5 minutes)
  var TOKEN_MAX_AGE_MS = 240000; // a token fetched early is only used while it has a minute to spare
  var DEBUG = /(\.webflow\.io|localhost|127\.0\.0\.1)$/.test(location.hostname);
  var MSG = {
    email: 'Please enter a valid email address.',
    phone: 'Please enter a valid mobile number.',
    type: 'Please select an enquiry type.',
    message: 'Please enter a message.',
    failed: 'Sorry, we could not send your enquiry. Please try again in a moment.',
    captcha: 'We could not verify your request. Please try again.',
    limited: 'Too many attempts. Please wait a few minutes and try again.'
  };
  var EMAIL_RE = /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i;

  function log() {
    if (DEBUG && window.console) console.info.apply(console, ['[lead]'].concat([].slice.call(arguments)));
  }

  // First page of this visit (the URL that brought the visitor in), kept for the browser session
  function landingPage() {
    try {
      var v = sessionStorage.getItem('modon_landing_page');
      if (!v) sessionStorage.setItem('modon_landing_page', (v = location.href));
      return v;
    } catch (e) {
      return location.href;
    }
  }
  landingPage();

  function withTimeout(promise, ms, message) {
    return new Promise(function (resolve, reject) {
      var t = setTimeout(function () { reject(new Error(message)); }, ms);
      promise.then(function (v) { clearTimeout(t); resolve(v); }, function (e) { clearTimeout(t); reject(e); });
    });
  }

  function urlParam(k) {
    try { return new URLSearchParams(location.search).get(k) || ''; } catch (e) { return ''; }
  }

  // Turnstile: reuse the copy webflow.js loads, or load it ourselves
  var tsPromise = null;
  function turnstileReady() {
    if (tsPromise) return tsPromise;
    tsPromise = new Promise(function (resolve, reject) {
      var waited = 0;
      (function check() {
        if (window.turnstile && window.turnstile.render) return resolve(window.turnstile);
        // webflow.js usually loads Turnstile for the site's other forms; give it 1.5 s before loading a second copy
        if (waited >= 1500 && !document.querySelector('script[src*="challenges.cloudflare.com/turnstile"]')) {
          var s = document.createElement('script');
          s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
          s.async = true;
          document.head.appendChild(s);
        }
        if ((waited += 100) > 20000) return reject(new Error('Turnstile did not load'));
        setTimeout(check, 100);
      })();
    });
    return tsPromise;
  }

  var style = document.createElement('style');
  style.textContent = '.modon-lead-error{display:none;margin-top:12px;color:#b42318;font-size:14px;line-height:1.4}' +
    '.modon-lead-captcha:not(:empty){margin-top:12px}';
  document.head.appendChild(style);

  function setup(form) {
    var name = form.getAttribute('data-name');
    var wrap = form.parentElement;
    var done = wrap && wrap.querySelector('.w-form-done');
    var fail = wrap && wrap.querySelector('.w-form-fail');
    var submit = form.querySelector('[type="submit"]');
    var label = submit ? (submit.tagName === 'INPUT' ? submit.value : submit.textContent) : '';
    var state = { busy: false, completed: false, widget: null, used: false, pending: null, token: null, fetching: null };

    // Honeypot: hidden from people, filled in by most bots
    var hp = document.createElement('input');
    hp.type = 'text';
    hp.name = 'website';
    hp.tabIndex = -1;
    hp.autocomplete = 'off';
    hp.setAttribute('aria-hidden', 'true');
    hp.style.cssText = 'position:absolute;left:-10000px;width:1px;height:1px;opacity:0';

    var box = document.createElement('div');
    box.className = 'modon-lead-captcha';
    var err = document.createElement('div');
    err.className = 'modon-lead-error';
    err.setAttribute('role', 'alert');

    var anchor = submit && form.contains(submit) ? submit : null;
    if (anchor) {
      anchor.parentNode.insertBefore(box, anchor);
      anchor.parentNode.insertBefore(err, anchor.nextSibling);
    } else {
      form.appendChild(box);
      form.appendChild(err);
    }
    form.appendChild(hp);

    // Webflow's own Turnstile check is wasted here: these forms never submit to Webflow. Stop webflow.js
    // adding it (if it hasn't yet) and remove it if it has; ours renders without a response field, so any
    // cf-turnstile-response in the form is Webflow's. Its other forms (newsletter, Hospitality) keep theirs.
    form.removeAttribute('data-turnstile-sitekey');
    function dropWebflowCaptcha() {
      [].forEach.call(form.querySelectorAll('input[name="cf-turnstile-response"]'), function (input) {
        var widget = input.parentElement;
        if (!widget || widget === form || box.contains(widget)) return input.remove();
        try { if (window.turnstile) window.turnstile.remove(widget); } catch (e) { /* not a widget it knows */ }
        if (widget.parentNode) widget.parentNode.removeChild(widget);
        log('removed Webflow captcha from', name);
      });
    }
    dropWebflowCaptcha();
    if (window.MutationObserver) {
      var watch = new MutationObserver(dropWebflowCaptcha);
      watch.observe(form, { childList: true, subtree: true });
      setTimeout(function () { watch.disconnect(); }, 15000);
    }

    // webflow.js disables Submit until its own captcha passes, and again whenever that captcha errors.
    // With its captcha gone from these forms nothing would turn it back on, so only our own
    // "Please wait..." state may disable the button.
    function keepSubmitEnabled() {
      if (submit && submit.disabled && !state.busy) submit.disabled = false;
    }
    keepSubmitEnabled();
    if (submit && window.MutationObserver) {
      new MutationObserver(keepSubmitEnabled).observe(submit, { attributes: true, attributeFilter: ['disabled'] });
    }

    // Fixable input problems show next to the button; send failures use Webflow's failure block,
    // which the site's tracking script reports as form_error
    function showError(text) { err.textContent = text; err.style.display = 'block'; }
    function showFailure(text) {
      if (!fail) return showError(text);
      var msg = fail.querySelector('div') || fail;
      msg.textContent = text;
      fail.style.display = 'block';
    }
    function hideError() {
      err.textContent = '';
      err.style.display = 'none';
      if (fail) fail.style.display = 'none';
    }

    // What webflow.js does on success: hide the form, show the thank-you block
    function showSuccess() {
      if (!done) return;
      if (fail) fail.style.display = 'none';
      form.style.display = 'none';
      done.style.display = 'block';
    }
    // Thank-you hidden again (popup closed or reopened): allow a new enquiry
    if (done) new MutationObserver(function () {
      if (state.completed && getComputedStyle(done).display === 'none') state.completed = false;
    }).observe(done, { attributes: true, attributeFilter: ['style', 'class'] });

    function setBusy(on) {
      if (!submit) return;
      submit.disabled = on;
      var text = on ? submit.getAttribute('data-wait') || 'Please wait...' : label;
      if (submit.tagName === 'INPUT') submit.value = text; else submit.textContent = text;
    }

    function field(dataName, fallback) {
      return form.querySelector('[data-name="' + dataName + '"]') || (fallback ? form.querySelector(fallback) : null);
    }
    function phoneInput() { return field('Phone', 'input[type="tel"]'); }
    function iti(el) {
      return el && window.intlTelInputGlobals ? window.intlTelInputGlobals.getInstance(el) : null;
    }

    function hidden(fieldName) {
      var el = form.querySelector('input[type="hidden"][name="' + fieldName + '"]');
      if (!el) {
        el = document.createElement('input');
        el.type = 'hidden';
        el.name = fieldName;
        el.setAttribute('data-name', fieldName);
        form.appendChild(el);
      }
      return el;
    }

    function validate() {
      var email = field('Email', 'input[type="email"]');
      if (email && email.value.trim() && !EMAIL_RE.test(email.value.trim())) return MSG.email;
      var phone = phoneInput(), i = iti(phone);
      if (phone && phone.value.trim() && i && window.intlTelInputUtils && !i.isValidNumber()) return MSG.phone;
      // No phone widget (Contact Us): optional +, then 8 to 15 digits once spaces and separators are removed
      if (phone && phone.value.trim() && !i && !/^\+?\d{8,15}$/.test(phone.value.replace(/[\s\-().]/g, ''))) return MSG.phone;
      if (name === 'Contact Us') {
        // Without a type the relay can't route it to Salesforce; the label also marks Message as required
        if (!form.querySelector('input[type="radio"]:checked')) return MSG.type;
        var message = field('Describe', 'textarea');
        if (message && !message.value.trim()) return MSG.message;
      }
      return '';
    }

    function projectContext() {
      var pc = window.modonPageContext || {};
      if (name !== 'Contact Us') return { interest: String(window.modonSfProject || '').trim(), region: pc.project_region || '' };
      var selected = field('Project Interest', 'select[name="Project-Interest"]');
      var key = String(selected && selected.value || '').toLowerCase().replace(/[^a-z0-9]/g, '');
      return (settings.projects || {})[key] || { interest: '', region: '' };
    }

    function syncProject() {
      var project = projectContext();
      hidden('sf_project_interest').value = project.interest;
      hidden('sf_region').value = project.region;
      return project;
    }
    syncProject();
    form.addEventListener('change', syncProject);
    form.addEventListener('reset', function () {
      state.completed = false;
      setTimeout(syncProject, 0); // reset applies field defaults after the event
    });

    // Field values keyed by the Webflow field name, plus the hidden values the relay maps
    function collect() {
      var project = syncProject();
      var out = {};
      [].forEach.call(form.elements, function (el) {
        var key = el.getAttribute('data-name') || el.name;
        if (!key || el === hp || el.disabled || /^(submit|button|reset|file|image)$/.test(el.type)) return;
        if ((el.type === 'checkbox' || el.type === 'radio') && !el.checked) return;
        if (/^(cf-turnstile-response|g-recaptcha-response)$/.test(key)) return;
        out[key] = el.value;
      });
      var phone = phoneInput(), i = iti(phone);
      if (phone && i && window.intlTelInputUtils) {
        var e164 = i.getNumber(window.intlTelInputUtils.numberFormat.E164);
        if (e164) out[phone.getAttribute('data-name') || phone.name] = e164;
        // Dial code of the chosen country, e.g. "20"; the relay sends it for Egypt (MIRE) leads
        out.phone_country_code = String((i.getSelectedCountryData() || {}).dialCode || '');
      }
      out.sf_project_interest = project.interest;
      out.sf_region = project.region;
      ['utm_source', 'utm_medium', 'utm_campaign'].forEach(function (k) {
        out[k] = (out[k] || urlParam(k)).slice(0, 255);
      });
      out.landing_page = (out.landing_page || landingPage()).slice(0, 255);
      out.page_url = location.href.slice(0, 255);
      return out;
    }

    // One token per attempt; Turnstile tokens are single use
    function getToken() {
      return turnstileReady().then(function (ts) {
        if (state.widget === null) throw new Error('captcha widget not ready');
        return new Promise(function (resolve, reject) {
          state.pending = { resolve: resolve, reject: reject };
          if (state.used) ts.reset(state.widget);
          state.used = true;
          ts.execute(state.widget);
          setTimeout(function () {
            if (state.pending && state.pending.resolve === resolve) {
              state.pending = null;
              reject(new Error('captcha timed out'));
            }
          }, CAPTCHA_TIMEOUT_MS);
        });
      });
    }

    // Fetch the token while the visitor fills in the form, so pressing Submit doesn't wait for the captcha.
    // If it needs a click ("Verify you are human"), the visitor sees it while typing instead of after submitting.
    function prefetchToken() {
      if (state.token || state.fetching || state.busy || state.completed || state.widget === null) return;
      state.fetching = getToken().then(function (t) {
        state.token = { value: t, at: Date.now() };
      }, function (e) {
        log('captcha prefetch:', e.message);
      }).then(function () { state.fetching = null; });
    }
    // The early token if it is still fresh, otherwise a new one (tokens are single use)
    function takeToken() {
      if (state.fetching) return state.fetching.then(takeToken);
      var t = state.token;
      state.token = null;
      if (t && Date.now() - t.at < TOKEN_MAX_AGE_MS) return Promise.resolve(t.value);
      return getToken();
    }
    form.addEventListener('focusin', prefetchToken);
    form.addEventListener('input', prefetchToken);

    turnstileReady().then(function (ts) {
      if (!settings.siteKey) throw new Error('no Turnstile site key configured');
      state.widget = ts.render(box, {
        sitekey: settings.siteKey,
        action: settings.action,
        execution: 'execute',
        appearance: 'interaction-only',
        'response-field': false, // webflow.js uses cf-turnstile-response for its own widget
        callback: function (token) {
          var p = state.pending;
          state.pending = null;
          if (p) p.resolve(token);
        },
        'error-callback': function () {
          var p = state.pending;
          state.pending = null;
          if (p) p.reject(new Error('captcha error'));
        }
      });
    }).catch(function (e) { log('captcha setup failed:', e.message); });

    function send(fields, token) {
      var ctrl = window.AbortController ? new AbortController() : null;
      var timer = ctrl && setTimeout(function () { ctrl.abort(); }, TIMEOUT_MS);
      return fetch(ENDPOINT, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        credentials: 'omit',
        body: JSON.stringify({ form: name, fields: fields, token: token, website: hp.value }),
        signal: ctrl ? ctrl.signal : undefined
      }).then(function (r) {
        return r.json().catch(function () { return {}; }).then(function (body) { return { status: r.status, body: body }; });
      }, function () {
        return { status: 0, body: {} };
      }).then(function (res) {
        if (timer) clearTimeout(timer);
        return res;
      });
    }

    form.addEventListener('submit', function (e) {
      // Webflow's own handler never runs: nothing goes to Webflow Forms
      e.preventDefault();
      e.stopImmediatePropagation();
      if (state.busy || state.completed) return;
      hideError();
      var problem = validate();
      if (problem) {
        // Same tracking-script lock as below: without this, the visitor's corrected resubmit is ignored for 15 s
        delete form.dataset.submitting;
        return showError(problem);
      }

      state.busy = true;
      setBusy(true);
      var fields = collect();
      // Turnstile can stay silent (blocked or broken browsers); never leave the visitor on "Please wait"
      withTimeout(takeToken(), CAPTCHA_TIMEOUT_MS, 'captcha timed out').then(function (token) {
        return send(fields, token);
      }, function (e2) {
        log(e2.message);
        return { status: -1, body: { error: 'captcha' } };
      }).then(function (res) {
        state.busy = false;
        setBusy(false);
        // The site's tracking script marks the form "submitting" on the first submit and blocks any other for 15 s,
        // which would cancel a retry; our busy flag already stops double clicks
        delete form.dataset.submitting;
        var error = res.body && res.body.error;
        log('relay answered', res.status, res.body && res.body.status ? res.body.status : error);
        if (res.body && res.body.ok) {
          state.completed = true;
          // A Customer Care case is not a lead (Modon, 2026-10-19). The site's tracking script skips
          // generate_lead when this flag is already set, and clears it when the form resets.
          if (fields.Radio === 'customer_care') {
            form.dataset.leadSent = '1';
            if (res.body.status === 'sent') {
              var slug = function (v) { return String(v || '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, ''); };
              var domain = String(fields.Email || '').split('@').pop().toLowerCase();
              window.dataLayer = window.dataLayer || [];
              window.dataLayer.push({
                event: 'customer_care_submit',
                form_name: 'contact_us',
                form_id: form.id,
                lead_type: 'contact_us',
                project_name: slug(fields['Project Interest']),
                enquiry_type: 'customer_care',
                budget_range: slug(fields.Budget),
                country: slug(fields.Country),
                submission_id: fields.submission_id || '',
                lead_test: /[?&]utm_test=1(&|$)/.test(location.search) || ['umww.com', 'omc.com', 'modon.com'].indexOf(domain) !== -1
              });
            }
          }
          return showSuccess();
        }
        showFailure(error === 'captcha' ? MSG.captcha : error === 'rate_limited' ? MSG.limited : MSG.failed);
      });
    }, true);

    return { name: name, preview: collect };
  }

  var forms = [];
  function init() {
    [].forEach.call(document.querySelectorAll('form[data-name]'), function (f) {
      if (FORMS.indexOf(f.getAttribute('data-name')) !== -1) forms.push(setup(f));
    });
    log('ready on', forms.length, 'form(s), relay', ENDPOINT);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();

  // In the console: modonLead.preview() shows what would be sent
  window.modonLead = {
    endpoint: ENDPOINT,
    preview: function () { return forms.map(function (f) { return { form: f.name, fields: f.preview() }; }); }
  };
})();
