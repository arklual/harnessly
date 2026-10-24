// The editor arrives in its own chunk (CodeMirror is most of it); until it does, the file shows as plain numbered lines
// in the box it will fill, so nothing jumps.
import { lazy, Suspense } from 'react';
import type { IFileEditorProps } from '@/next/features/pane/editor/file-editor';
import '@/next/styles/editor.css';

const FileEditor = lazy(() => import('@/next/features/pane/editor/file-editor'));

const LINES_SHOWN = 200;

const Plain = ({ text }: { text: string }) => (
  <div className="hx-fed" data-kind="plain">
    <div className="hx-fed__main">
      <div className="hx-code hx-pane__code">
        <div className="hx-code__body">
          {text
            .split('\n')
            .slice(0, LINES_SHOWN)
            .map((line, i) => (
              // The lines of a file have no ids; their place is what they are.
              <div key={i} className="hx-code__line">
                <span className="hx-code__ln">{i + 1}</span>
                <span>{line}</span>
              </div>
            ))}
        </div>
      </div>
    </div>
  </div>
);

const LazyFileEditor = (props: IFileEditorProps) => (
  <Suspense fallback={<Plain text={props.initial.text} />}>
    <FileEditor {...props} />
  </Suspense>
);

export default LazyFileEditor;
