/* "Email me my plan" for the calculator pages (distance-guide.html,
   placement-calculator.html). Uses the site's existing Web3Forms setup,
   the same access key and submit flow as the consultation form on
   book-a-consultation.html: the submission carries the visitor's email
   (used as the reply-to) plus a plain-text summary of the current setup,
   and the Web3Forms auto-reply option (already enabled for the consult
   form) sends the visitor their copy. */
(function () {
  'use strict';

  var WEB3FORMS_ACCESS_KEY = 'd1c9ad5b-e1ba-4baa-a590-8c96024cd8a0';

  function textOf(el) {
    return el ? el.textContent.replace(/\s+/g, ' ').trim() : '';
  }

  function buildSummary(tool) {
    var lines = ['Your BudgetProjectors plan', 'Tool: ' + tool, ''];
    if (window.BPRoom) {
      var st = BPRoom.get();
      lines.push('Screen: ' + st.diag + ' in diagonal (' + st.aspect + ')');
      if (st.model) lines.push('Projector: ' + st.model);
      lines.push('Seating distance: ' + st.seatFt + ' ft');
      lines.push('Screen gain: ' + st.gain);
      lines.push('');
    }
    /* The page's own verdict/result block, whichever tool this is. */
    var res = document.getElementById('calc-plan-result') ||
              document.getElementById('place-result');
    var t = textOf(res);
    if (t) lines.push('Result: ' + t.slice(0, 700));
    var sel = document.getElementById('calc-selected') ||
              document.getElementById('place-selected');
    var s = textOf(sel);
    if (s) lines.push('Model details: ' + s);
    lines.push('');
    lines.push('Your plan online: ' + window.location.href.split('#')[0]);
    lines.push('Made with the free calculators at BudgetProjectors.org');
    return lines.join('\n');
  }

  document.querySelectorAll('.plan-form').forEach(function (form) {
    var wrap = form.closest('.plan-email') || form.parentElement;
    var success = wrap.querySelector('.plan-success');
    var error = form.querySelector('.plan-error');
    var submitBtn = form.querySelector('.plan-submit');
    var emailInput = form.querySelector('.plan-email-input');
    var tool = form.getAttribute('data-tool') || 'Calculator';

    form.addEventListener('submit', function (e) {
      e.preventDefault();
      if (error) error.hidden = true;

      var email = emailInput ? emailInput.value.trim() : '';
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        if (error) {
          error.textContent = 'Please enter a valid email address.';
          error.hidden = false;
        }
        if (emailInput) emailInput.focus();
        return;
      }

      submitBtn.disabled = true;
      submitBtn.textContent = 'Sending...';

      var data = new FormData();
      data.append('access_key', WEB3FORMS_ACCESS_KEY);
      data.append('subject', 'Your BudgetProjectors plan: ' + tool);
      data.append('from_name', 'BudgetProjectors');
      data.append('email', email);
      data.append('tool', tool);
      data.append('plan', buildSummary(tool));
      var bot = form.querySelector('input[name="botcheck"]');
      if (bot && bot.checked) data.append('botcheck', 'true');

      fetch('https://api.web3forms.com/submit', {
        method: 'POST',
        headers: { 'Accept': 'application/json' },
        body: data
      }).then(function (res) { return res.json(); }).then(function (json) {
        if (json.success) {
          form.hidden = true;
          if (success) {
            success.hidden = false;
            success.scrollIntoView({ behavior: 'smooth', block: 'start' });
          }
        } else {
          throw new Error(json.message || 'Submit failed');
        }
      }).catch(function () {
        if (error) {
          error.textContent = 'Something did not go through. Please try again.';
          error.hidden = false;
        }
        submitBtn.disabled = false;
        submitBtn.textContent = 'Email My Plan';
      });
    });
  });
})();
