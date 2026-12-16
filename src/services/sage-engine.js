export const defaultSageServer = 'https://sagecell.sagemath.org';
const server = (import.meta.env.VITE_SAGECELL_URL || defaultSageServer).replace(/\/+$/, '');

export function mountEngine({ loading, ready, failed }) {
  const script = document.createElement('script');
  script.src = `${server}/static/embedded_sagecell.js`;
  const timeout = setTimeout(() => loading('SageMathCell is taking longer than expected to load. You can keep editing.'), 5000);
  const deadline = setTimeout(() => failed('SageMathCell did not load. Your code is still available.'), 18000);
  script.addEventListener('load', () => {
    clearTimeout(timeout);
    clearTimeout(deadline);
    if (window.sagecell?.makeSagecell) ready(window.sagecell);
    else failed('The SageMathCell editor could not initialize.');
  });
  script.addEventListener('error', () => {
    clearTimeout(timeout);
    clearTimeout(deadline);
    failed('SageMathCell could not be reached. Your code is still available.');
  });
  document.head.append(script);
}
