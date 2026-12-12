import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';

/** Block markdown (prompts, explanations). */
export const md = (s: string) => <ReactMarkdown remarkPlugins={[remarkGfm]}>{s}</ReactMarkdown>;
/** Inline markdown (bold, code) in one-line text such as answer options, without a wrapping paragraph. */
export const mdInline = (s: string) => (
  <ReactMarkdown remarkPlugins={[remarkGfm]} components={{ p: ({ children }) => <>{children}</> }}>
    {s}
  </ReactMarkdown>
);
