const demoForm = document.querySelector('.contact-form');
const submitButton = demoForm.querySelector('button[type="submit"]');
const feedback = demoForm.querySelector('.contact-feedback');
demoForm.addEventListener('invalid', (event) => {
  event.target.setAttribute('aria-invalid', 'true');
  feedback.textContent = 'Check the required fields and correct any highlighted details.';
}, true);
demoForm.addEventListener('input', (event) => {
  if (event.target.validity?.valid) event.target.removeAttribute('aria-invalid');
  feedback.textContent = '';
});
demoForm.addEventListener('submit', (event) => {
  event.preventDefault();
  submitButton.disabled = true;
  demoForm.setAttribute('aria-busy', 'true');
  feedback.textContent = 'Checking your demo enquiry…';
  window.setTimeout(() => {
    demoForm.removeAttribute('aria-busy');
    submitButton.disabled = false;
    feedback.textContent = 'Your details passed validation. This is a demo, so no enquiry was sent.';
  }, 220);
});
submitButton.disabled = false;
