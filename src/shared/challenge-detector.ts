/**
 * Determines whether a CAPTCHA iframe represents a visible interactive challenge
 * rather than a passive background badge (such as Google Flow's invisible reCAPTCHA Enterprise badge).
 */
export function isVisibleCaptchaChallengeFrame(
  iframe: Element,
  win: Window = window
): boolean {
  const src = (iframe.getAttribute('src') || '').toLowerCase();
  if (iframe.closest('.grecaptcha-badge')) {
    return false;
  }
  if (src.includes('recaptcha') && src.includes('size=invisible')) {
    return false;
  }

  let node: Element | null = iframe;
  while (node && node !== iframe.ownerDocument?.documentElement) {
    const style = win.getComputedStyle(node);
    if (
      style.display === 'none' ||
      style.visibility === 'hidden' ||
      Number.parseFloat(style.opacity) === 0
    ) {
      return false;
    }
    node = node.parentElement;
  }

  const rect = (iframe as HTMLElement).getBoundingClientRect();
  if (rect.width < 120 || rect.height < 50) {
    return false;
  }

  return (
    rect.bottom > 0 &&
    rect.right > 0 &&
    rect.top < win.innerHeight &&
    rect.left < win.innerWidth
  );
}

/**
 * Checks whether the current Flow page is showing a Google sign-in screen
 * or a real visible interactive CAPTCHA / human-verification challenge.
 */
export function detectAuthOrChallenge(
  doc: Document = document,
  win: Window = window
): string | null {
  const url = win.location.href.toLowerCase();
  if (
    url.includes('accounts.google.com') ||
    url.includes('/signin') ||
    url.includes('/challenge') ||
    url.includes('servicelogin')
  ) {
    return 'Tab hiện tại đang ở trang đăng nhập Google. Hãy đăng nhập xong trên Flow rồi bấm Tiếp tục (Resume).';
  }

  const bodyText = (doc.body?.innerText || '').toLowerCase();
  const phrases = [
    'verify you are human',
    'i am not a robot',
    'tôi không phải người máy',
    'xác minh bạn là con người',
    'unusual traffic',
  ];
  if (phrases.some((p) => bodyText.includes(p))) {
    return 'Trang web yêu cầu xác minh bảo mật (CAPTCHA). Vui lòng xác nhận trực tiếp trên trang rồi bấm Tiếp tục (Resume).';
  }

  const captchaFrames = Array.from(
    doc.querySelectorAll(
      'iframe[src*="recaptcha"], iframe[src*="turnstile"], iframe[src*="hcaptcha"]'
    )
  );
  if (captchaFrames.some((frame) => isVisibleCaptchaChallengeFrame(frame, win))) {
    return 'Phát hiện hộp thoại xác minh CAPTCHA trên trang. Hãy hoàn tất trên tab Flow rồi bấm Tiếp tục (Resume).';
  }

  return null;
}
