/**
 * Smart LGSTX: CTA Attribution Script
 * First-touch UTM capture + CTA click tracking → GA4 and the Meta Pixel
 */
(function () {
  'use strict';

  // ── First-touch UTM capture (sessionStorage, one write per session) ────────
  // In try: when a browser blocks cookies and site data, sessionStorage throws,
  // and that must not stop the rest of this script.
  try {
    if (!sessionStorage.getItem('sl_ft')) {
      var p = new URLSearchParams(window.location.search);
      sessionStorage.setItem('sl_ft', JSON.stringify({
        source:   p.get('utm_source')   || '(direct)',
        medium:   p.get('utm_medium')   || '(none)',
        campaign: p.get('utm_campaign') || '(none)',
        landing:  window.location.pathname
      }));
    }
  } catch (e) {}

  function getFirstTouch() {
    try { return JSON.parse(sessionStorage.getItem('sl_ft') || '{}'); }
    catch (e) { return {}; }
  }

  // ── Your Privacy Choices: is sharing with Meta off right now? ─────────────
  // Each page's head skips the Meta Pixel when the visitor turned sharing off at
  // /privacy-choices or the browser sends Global Privacy Control (GPC). A page
  // that was already open when the visitor opted out stops too: every Meta call
  // below checks first, and when the tab comes back into view the pixel is told
  // to stop sending (Meta's consent revoke), which also covers Meta's own
  // automatic events and the inline Meta calls on the calculator.
  function sharingOff() {
    return navigator.globalPrivacyControl === true ||
      /(?:^|;\s*)sl_privacy=no_share(?:;|$)/.test(document.cookie);
  }
  var metaRevoked = false;
  function stopMetaIfOff() {
    if (metaRevoked || typeof fbq !== 'function' || !sharingOff()) return;
    metaRevoked = true;
    try { fbq('consent', 'revoke'); } catch (e) {}
  }
  document.addEventListener('visibilitychange', function () { if (!document.hidden) stopMetaIfOff(); });
  window.addEventListener('focus', stopMetaIfOff);
  // Before any click or key press reaches the pixel's own listeners
  window.addEventListener('pointerdown', stopMetaIfOff, true);
  window.addEventListener('keydown', stopMetaIfOff, true);

  // ── Meta Pixel mirror ─────────────────────────────────────────────────────
  // Every event fired below also goes to the Meta Pixel, so Ads Manager can
  // tie ads to contacts and bookings. Meta's standard events where one fits
  // (Contact, Schedule), custom events for the rest. Only the action and where
  // it happened go to Meta: never names, emails, phone numbers or form text.
  var META_EVENTS = {
    phone_click:            ['track', 'Contact'],
    email_click:            ['track', 'Contact'],
    calendly_booked:        ['track', 'Schedule'],
    cta_click:              ['trackCustom', 'CTAClick'],
    social_click:           ['trackCustom', 'SocialClick'],
    calendly_opened:        ['trackCustom', 'CalendlyOpened'],
    calendly_time_selected: ['trackCustom', 'CalendlyTimeSelected']
  };
  var META_PARAMS = ['cta_location', 'cta_mode', 'social_network'];

  function fireMeta(eventName, extra) {
    var m = META_EVENTS[eventName];
    if (!m || typeof fbq !== 'function') return;
    if (sharingOff()) { stopMetaIfOff(); return; }
    var params = {};
    META_PARAMS.forEach(function (k) { if (extra && extra[k]) params[k] = extra[k]; });
    if (eventName === 'phone_click') params.contact_method = 'phone';
    if (eventName === 'email_click') params.contact_method = 'email';
    fbq(m[0], m[1], params);
  }

  function fire(eventName, extra) {
    // A Meta failure must never cost the GA4 event
    try { fireMeta(eventName, extra); } catch (e) {}
    if (typeof gtag !== 'function') return;
    var payload = Object.assign(
      { page: window.location.pathname },
      getFirstTouch(),
      extra || {}
    );
    gtag('event', eventName, payload);
  }

  // ── CTA location: walk up DOM, check data-cta-location or section index ──
  function getLocation(el) {
    var node = el;
    while (node && node !== document.body) {
      if (node.dataset && node.dataset.ctaLocation) return node.dataset.ctaLocation;
      node = node.parentElement;
    }
    if (el.closest('nav'))    return 'nav';
    if (el.closest('footer')) return 'footer';
    var secs = Array.from(document.querySelectorAll('section'));
    for (var i = 0; i < secs.length; i++) {
      if (secs[i].contains(el)) {
        // Section 0 is almost always the hero on every page
        return i === 0 ? 'hero' : 'section-' + i;
      }
    }
    return 'page';
  }

  // ── Phone clicks ──────────────────────────────────────────────────────────
  document.addEventListener('click', function (e) {
    var t = e.target.closest('a[href^="tel:"]');
    if (!t) return;
    fire('phone_click', {
      event_category: 'contact',
      cta_mode: 'call',
      cta_location: t.dataset.ctaLocation || getLocation(t)
    });
  });

  // ── Email clicks (mailto: links) ──────────────────────────────────────────
  // Sends where the link sits on the page, never the address itself:
  // Google Analytics policy forbids sending email addresses in event data.
  document.addEventListener('click', function (e) {
    var t = e.target.closest('a[href^="mailto:"]');
    if (!t) return;
    fire('email_click', {
      event_category: 'contact',
      cta_mode: 'email',
      cta_location: t.dataset.ctaLocation || getLocation(t)
    });
  });

  // ── Calendly popup button clicks ──────────────────────────────────────────
  document.addEventListener('click', function (e) {
    var t = e.target.closest('[onclick*="Calendly"]');
    if (!t) return;
    fire('cta_click', {
      cta_mode: 'calendly',
      cta_location: getLocation(t)
    });
  });

  // ── Contact page CTA clicks ───────────────────────────────────────────────
  // /contact (Talk to Chris) is cta_mode "talk", /contact?intent=write (Contact
  // Us) is "form", /contact?intent=book is "calendly". Book buttons also open
  // the popup through slCalendly, so the Calendly listener above already
  // counted them; skip them here so one click is one event.
  document.addEventListener('click', function (e) {
    var t = e.target.closest('a[href*="get-your-free-audit"], a[href="/contact"], a[href^="/contact?"]');
    if (!t || /Calendly/.test(t.getAttribute('onclick') || '')) return;
    var intent = (/[?&]intent=(\w+)/.exec(t.getAttribute('href')) || [])[1];
    fire('cta_click', {
      cta_mode: intent === 'write' ? 'form' : intent === 'book' ? 'calendly' : 'talk',
      cta_location: getLocation(t)
    });
  });

  // ── Social profile clicks (footer LinkedIn / Facebook / Instagram icons) ──
  // Sends the network and the clean profile URL so GA4 reports stay readable.
  document.addEventListener('click', function (e) {
    var t = e.target.closest('a[data-social]');
    if (!t) return;
    fire('social_click', {
      event_category: 'social',
      social_network: t.dataset.social,
      cta_location: t.dataset.ctaLocation || getLocation(t),
      link_url: t.href,
      link_domain: t.hostname,
      outbound: true
    });
  });

  // ── Engagement taps (GA4 only): FAQ opens, surcharge rows, testimonial
  // "Read more". Elements opt in with data-track and data-track-item.
  document.addEventListener('toggle', function (e) {
    var d = e.target;
    if (!d || d.tagName !== 'DETAILS' || !d.open || !d.dataset.track) return;
    fire(d.dataset.track, { item: d.dataset.trackItem || '', cta_location: getLocation(d) });
  }, true);
  document.addEventListener('click', function (e) {
    var t = e.target.closest('button[data-track]');
    if (!t || t.getAttribute('aria-expanded') === 'false') return;
    fire(t.dataset.track, { item: t.dataset.trackItem || '', cta_location: getLocation(t) });
  });

  // ── Calendly booking funnel events ────────────────────────────────────────
  // Calendly posts these from https://calendly.com (the check in Calendly's own
  // embed docs), and posts event_type_viewed twice, milliseconds apart, for one
  // popup open (seen on the live site Oct 16, 2026). Ignoring other origins stops
  // another page faking a booking; ignoring repeats within 2 seconds stops one
  // open or booking counting twice.
  var calendlyLast = {};
  window.addEventListener('message', function (e) {
    if (e.origin !== 'https://calendly.com') return;
    if (!e.data || !e.data.event) return;
    if (e.data.event.indexOf('calendly') !== 0) return;
    var ev = e.data.event;
    var now = Date.now();
    if (calendlyLast[ev] && now - calendlyLast[ev] < 2000) return;
    calendlyLast[ev] = now;
    var ft = getFirstTouch();
    // cta_mode tells a popup someone opened apart from the calendar that
    // /contact shows inline on load (Talk to Chris on desktop, Book)
    if (ev === 'calendly.event_type_viewed')
      fire('calendly_opened', { event_category: 'engagement', cta_mode: window.slCalInline && !document.querySelector('.calendly-overlay') ? 'inline' : 'popup' });
    if (ev === 'calendly.date_and_time_selected')
      fire('calendly_time_selected', { event_category: 'engagement' });
    if (ev === 'calendly.event_scheduled')
      fire('calendly_booked', {
        event_category: 'conversion',
        event_label: 'call_scheduled',
        // Surface first-touch explicitly on the key conversion event
        first_touch_source:   ft.source,
        first_touch_medium:   ft.medium,
        first_touch_campaign: ft.campaign,
        first_touch_landing:  ft.landing
      });
  });

  // ── Form starts and submits (GA4 and Meta) ───────────────────────────────
  // GA4 Enhanced Measurement never recorded these here: 0 form_start and 0
  // form_submit on the whole property Oct 19 to Nov 1, 2026, while a confirmed
  // lead came through. Both forms post with fetch, so they are sent here instead.
  // form_start: the first time someone focuses a field, once per form per page
  // view. form_submit: each press of Send that the browser accepts (required
  // fields filled), counted before Formspree answers. generate_lead stays the
  // confirmed count; starts minus leads is abandonment. Only the form's id and
  // the page go out, never what was typed.
  function formOf(el) {
    return el && el.closest && el.closest('form[action*="formspree.io"]');
  }
  var startedForms = {};
  document.addEventListener('focusin', function (e) {
    // A field, not the Send button: pressing Send on an empty form is not a start
    if (!e.target.matches || !e.target.matches('input, select, textarea')) return;
    var f = formOf(e.target);
    if (!f) return;
    var id = f.id || 'unnamed_form';
    if (startedForms[id]) return;
    startedForms[id] = true;
    if (typeof gtag === 'function') gtag('event', 'form_start', { form_id: id, form_destination: 'formspree', page: window.location.pathname });
    if (typeof fbq !== 'function') return;
    if (sharingOff()) { stopMetaIfOff(); return; }
    fbq('trackCustom', 'FormStart', { form_id: id });
  });
  // Capture phase, so it runs before the page's own handler stops the post
  document.addEventListener('submit', function (e) {
    var f = formOf(e.target);
    if (!f || typeof gtag !== 'function') return;
    gtag('event', 'form_submit', { form_id: f.id || 'unnamed_form', form_destination: 'formspree', page: window.location.pathname });
  }, true);

  // ── Form problems (GA4 only, never Meta) ─────────────────────────────────
  // form_error carries one fixed word in error_reason: missing_field, bad_email,
  // human_check or server. Never the message shown and never what was typed.
  // Each reason goes out once per page view.
  var formErrorsSent = {};
  function formError(reason) {
    if (formErrorsSent[reason] || typeof gtag !== 'function') return;
    formErrorsSent[reason] = true;
    gtag('event', 'form_error', { error_reason: reason });
  }
  // The browser blocked Send: "invalid" fires on each field it stopped at. It
  // doesn't bubble, so it is caught in the capture phase.
  document.addEventListener('invalid', function (e) {
    if (!formOf(e.target)) return;
    var v = e.target.validity;
    if (v.valueMissing) formError('missing_field');
    else if (v.typeMismatch && e.target.type === 'email') formError('bad_email');
  }, true);
  // Formspree said no, or could not be reached. The form pages call this with
  // the failed response, or with nothing when there was no response at all.
  // Formspree's reply is read only to pick the word, and is not sent anywhere.
  window.slFormFail = function (res) {
    try {
      if (!res) { formError('server'); return; }
      res.clone().json().then(function (j) {
        var list = (j && j.errors) || [];
        if (!list.length) list = [{ message: (j && j.error) || '' }];
        list.forEach(function (x) {
          if (/captcha/i.test((x.code || '') + ' ' + (x.message || ''))) formError('human_check');
          else if (/^(REQUIRED_FIELD_(EMPTY|MISSING)|EMPTY)$/.test(x.code)) formError('missing_field');
          else if (x.code === 'TYPE_EMAIL') formError('bad_email');
          else formError('server');
        });
      }).catch(function () { formError('server'); });
    } catch (e) {}
  };

  // ── Your Privacy Choices: what visitors see, and what reports and leads carry ──
  var gpcOn = navigator.globalPrivacyControl === true;
  if (sharingOff()) {
    // GA4 gets one meta_pixel_off per session, so reports can show how much
    // traffic Meta can't see
    try {
      if (!sessionStorage.getItem('sl_mpo')) {
        sessionStorage.setItem('sl_mpo', '1');
        fire('meta_pixel_off', { reason: gpcOn ? 'gpc' : 'choice' });
      }
    } catch (e) {}
    // California's rules ask the site to show that the opt out was honored, with
    // "Opt-Out Request Honored" as their example (11 CCR 7025(c)(6), 7026(g)).
    // The note sits next to the footer link, in the link's own color.
    var addNote = function () {
      Array.prototype.forEach.call(document.querySelectorAll('footer a[href="/privacy-choices"]'), function (a) {
        if (a.parentNode.querySelector('.sl-optout-note')) return;
        var note = document.createElement('span');
        note.className = 'sl-optout-note';
        note.style.whiteSpace = 'nowrap';
        note.style.color = getComputedStyle(a).color;
        note.textContent = 'Opt-Out Request Honored';
        a.parentNode.insertBefore(note, a.nextSibling);
        // The separator stays outside the no-wrap span so phones can break the line there
        a.parentNode.insertBefore(document.createTextNode(' \u00a0\u00b7\u00a0 '), note);
      });
    };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', addNote);
    else addNote();
  }

  // A visitor who opted out and then sends a form is no longer anonymous, and the
  // opt out should follow them (11 CCR 7025(c)(1)). The form carries a
  // privacy_opt_out field so their lead is never uploaded to Meta or another ad
  // platform. Set in the capture phase, before the page's own submit code runs.
  function markForm(f) {
    var input = f.querySelector('input[name="privacy_opt_out"]');
    if (!sharingOff()) { if (input) input.parentNode.removeChild(input); return; }
    if (!input) {
      input = document.createElement('input');
      input.type = 'hidden';
      input.name = 'privacy_opt_out';
      f.appendChild(input);
    }
    input.value = navigator.globalPrivacyControl === true
      ? 'Yes (Global Privacy Control): do not share this lead with Meta or other ad platforms'
      : 'Yes (Your Privacy Choices): do not share this lead with Meta or other ad platforms';
  }
  document.addEventListener('submit', function (e) {
    var f = e.target;
    if (f && f.matches && f.matches('form[action*="formspree.io"]')) markForm(f);
  }, true);
  Array.prototype.forEach.call(document.querySelectorAll('form[action*="formspree.io"]'), markForm);

  // The Back button can restore a page with its old scripts still running. If the
  // visitor turned sharing off in the meantime, reload so the pixel check runs again.
  window.addEventListener('pageshow', function (e) {
    if (e.persisted && typeof fbq === 'function' &&
        /(?:^|;\s*)sl_privacy=no_share(?:;|$)/.test(document.cookie)) location.reload();
  });

})();

/* Scroll depth: 25, 50 and 75 percent, once each per page view.
   Google's own "scroll" event already covers 90, so 90 is not sent here. */
(function () {
  var marks = [25, 50, 75], waiting = false;
  function check() {
    waiting = false;
    var d = document.documentElement;
    var seen = (window.pageYOffset + window.innerHeight) / d.scrollHeight * 100;
    while (marks.length && seen >= marks[0]) {
      var m = marks.shift();
      if (typeof window.gtag === 'function') window.gtag('event', 'scroll_depth', { percent_scrolled: m });
    }
    if (!marks.length) window.removeEventListener('scroll', onScroll);
  }
  function onScroll() { if (!waiting) { waiting = true; requestAnimationFrame(check); } }
  window.addEventListener('scroll', onScroll, { passive: true });
})();
