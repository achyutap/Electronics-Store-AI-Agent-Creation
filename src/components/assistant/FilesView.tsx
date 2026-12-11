import { useEffect, useState } from 'react';
import { ActivityIndicator, Image, Modal, Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Feather } from '../Icon';
import { useTheme } from '../../context/ThemeContext';
import { IconButton, Txt, tap } from '../ui';
import { RADIUS } from '../../theme/palettes';
import { AgentError, fetchFileText, fileSource, isCsv, isImage, listFiles } from '../../lib/agent';
import type { FileRef } from '../../hooks/useAgentRun';

const fmtSize = (n?: number) =>
  typeof n !== 'number' ? '' : n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1048576).toFixed(1)} MB`;

/**
 * Files a run produced. Charts/images are shown inline (tap for full screen); CSV/XLSX are rows with
 * a size and, for CSV, a preview of the first 20 rows. Raw query dumps are tucked under "Raw data".
 * `version` busts the image cache when a follow-up overwrites a file with the same name.
 */
export default function FilesView({ sessionId, files, version }: { sessionId: string; files: FileRef[]; version: string }) {
  const { c } = useTheme();
  const [sizes, setSizes] = useState<Record<string, number> | null>(null);
  const [expired, setExpired] = useState(false);
  const [showRaw, setShowRaw] = useState(false);

  const images = files.filter((f) => f.kind === 'file' && isImage(f.name));
  const docs = files.filter((f) => f.kind === 'file' && !isImage(f.name));
  const raw = files.filter((f) => f.kind === 'data' && !/\.json$/i.test(f.name)); // CSV copy is enough
  const needList = docs.length + raw.length > 0;

  useEffect(() => {
    if (!needList || !sessionId) return;
    let alive = true;
    listFiles(sessionId)
      .then((l) => alive && setSizes(Object.fromEntries(l.map((f) => [f.name, f.size]))))
      .catch((e) => alive && e instanceof AgentError && e.code === 'expired' && setExpired(true));
    return () => {
      alive = false;
    };
  }, [needList, sessionId, version]);

  if (!files.length) return null;
  return (
    <View style={{ marginTop: 12, gap: 10 }}>
      {images.map((f) => (
        <ImageFile key={f.name} sessionId={sessionId} name={f.name} version={version} />
      ))}
      {docs.map((f) => (
        <DocFile key={f.name} sessionId={sessionId} name={f.name} size={sizes?.[f.name]} expired={expired || (sizes !== null && !(f.name in sizes))} />
      ))}
      {raw.length > 0 && (
        <View>
          <Pressable onPress={() => { tap(); setShowRaw(!showRaw); }} hitSlop={8} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', paddingVertical: 4 }}>
            <Feather name={showRaw ? 'chevron-down' : 'chevron-right'} size={15} color={c.muted} />
            <Txt variant="caption" muted>
              Raw query data ({raw.length})
            </Txt>
          </Pressable>
          {showRaw && (
            <View style={{ gap: 8, marginTop: 6 }}>
              {raw.map((f) => (
                <DocFile key={f.name} sessionId={sessionId} name={f.name} size={sizes?.[f.name]} expired={expired || (sizes !== null && !(f.name in sizes))} />
              ))}
            </View>
          )}
        </View>
      )}
    </View>
  );
}

function Expired({ name, icon = 'image' }: { name: string; icon?: string }) {
  const { c } = useTheme();
  return (
    <View style={[styles.row, { borderColor: c.border, backgroundColor: c.surface }]}>
      <Feather name={icon} size={16} color={c.muted} />
      <View style={{ flex: 1 }}>
        <Txt variant="small" muted numberOfLines={1}>
          {name}
        </Txt>
        <Txt variant="caption" muted>
          Expired: the engine deleted this chat's files after 30 idle minutes.
        </Txt>
      </View>
    </View>
  );
}

function ImageFile({ sessionId, name, version }: { sessionId: string; name: string; version: string }) {
  const { c } = useTheme();
  const { width } = useWindowDimensions();
  const [state, setState] = useState<'loading' | 'ok' | 'error'>('loading');
  const [ratio, setRatio] = useState(4 / 3);
  const [full, setFull] = useState(false);
  const src = fileSource(sessionId, name);
  const source = { ...src, uri: `${src.uri}?v=${encodeURIComponent(version)}` };

  if (state === 'error') return <Expired name={name} />;
  const w = Math.min(width - 40, 640);
  return (
    <>
      <Pressable
        onPress={() => state === 'ok' && setFull(true)}
        style={[styles.imageBox, { borderColor: c.border, backgroundColor: c.imageBg }]}
      >
        <Image
          source={source}
          style={{ width: w - 2, height: (w - 2) / ratio }}
          resizeMode="contain"
          onLoad={(e: any) => {
            const s = e?.nativeEvent?.source;
            if (s?.width && s?.height) setRatio(s.width / s.height);
            setState('ok');
          }}
          onError={() => setState('error')}
        />
        {state === 'loading' && (
          <View style={StyleSheet.absoluteFill}>
            <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
              <ActivityIndicator color={c.muted} />
            </View>
          </View>
        )}
        {state === 'ok' && (
          <View style={[styles.zoomHint, { backgroundColor: c.card, borderColor: c.border }]}>
            <Feather name="maximize-2" size={13} color={c.textSoft} />
          </View>
        )}
      </Pressable>
      <Txt variant="caption" muted numberOfLines={1} style={{ marginTop: -4 }}>
        {name}
      </Txt>
      {full && <FullImage source={source} ratio={ratio} name={name} onClose={() => setFull(false)} />}
    </>
  );
}

/** Full-screen viewer. Tap the picture to zoom in (2.5×) and pan; tap again to fit. */
function FullImage({ source, ratio, name, onClose }: any) {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const [zoom, setZoom] = useState(1);
  const fitW = width;
  const fitH = Math.min(width / ratio, height - 140);
  const w = (fitH * ratio) * zoom;
  const h = fitH * zoom;
  return (
    <Modal visible animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <View style={{ flex: 1, backgroundColor: c.bg, paddingTop: insets.top }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 8, height: 56 }}>
          <IconButton icon="x" onPress={onClose} />
          <Txt variant="small" weight="medium" numberOfLines={1} style={{ flex: 1, marginLeft: 6 }}>
            {name}
          </Txt>
          <Txt variant="caption" muted style={{ marginRight: 12 }}>
            {zoom > 1 ? 'Tap to fit' : 'Tap to zoom'}
          </Txt>
        </View>
        <ScrollView contentContainerStyle={{ flexGrow: 1, justifyContent: 'center' }} nestedScrollEnabled>
          <ScrollView horizontal contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', alignItems: 'center', minWidth: fitW }} nestedScrollEnabled>
            <Pressable onPress={() => setZoom(zoom > 1 ? 1 : 2.5)}>
              <Image source={source} style={{ width: w, height: h }} resizeMode="contain" />
            </Pressable>
          </ScrollView>
        </ScrollView>
      </View>
    </Modal>
  );
}

function DocFile({ sessionId, name, size, expired }: { sessionId: string; name: string; size?: number; expired: boolean }) {
  const { c } = useTheme();
  const [preview, setPreview] = useState<string[][] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [gone, setGone] = useState(false);
  const csv = isCsv(name);
  if (expired || gone) return <Expired name={name} icon="file-text" />;

  const toggle = async () => {
    if (preview) return setPreview(null);
    setLoading(true);
    setError('');
    try {
      setPreview(parseCsv(await fetchFileText(sessionId, name), 21));
    } catch (e) {
      if (e instanceof AgentError && e.code === 'expired') setGone(true);
      else setError(e.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <View style={[styles.doc, { borderColor: c.border, backgroundColor: c.card }]}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <Feather name={csv || /\.xlsx?$/i.test(name) ? 'file-spreadsheet' : 'file-text'} size={18} color={c.textSoft} />
        <View style={{ flex: 1 }}>
          <Txt variant="small" weight="medium" numberOfLines={1}>
            {name}
          </Txt>
          {!!fmtSize(size) && (
            <Txt variant="caption" muted>
              {fmtSize(size)}
            </Txt>
          )}
        </View>
        {csv && (
          <Pressable onPress={() => { tap(); toggle(); }} hitSlop={8} style={{ paddingHorizontal: 10, height: 30, borderRadius: RADIUS.pill, borderWidth: 1, borderColor: c.border, justifyContent: 'center' }}>
            {loading ? (
              <ActivityIndicator size="small" color={c.muted} />
            ) : (
              <Txt variant="caption" weight="semibold">
                {preview ? 'Hide' : 'Preview'}
              </Txt>
            )}
          </Pressable>
        )}
      </View>
      {!!error && (
        <Txt variant="caption" color={c.danger} style={{ marginTop: 8 }}>
          {error}
        </Txt>
      )}
      {preview && <CsvTable rows={preview} />}
    </View>
  );
}

function CsvTable({ rows }: { rows: string[][] }) {
  const { c } = useTheme();
  if (!rows.length) return <Txt variant="caption" muted style={{ marginTop: 8 }}>Empty file.</Txt>;
  const [head, ...body] = rows;
  const cols = head.length;
  const widths = head.map((_, i) => Math.min(220, Math.max(64, ...rows.map((r) => String(r[i] ?? '').length * 7.2 + 16))));
  return (
    <View style={{ marginTop: 10 }}>
      <ScrollView horizontal nestedScrollEnabled style={{ borderRadius: RADIUS.sm, borderWidth: StyleSheet.hairlineWidth, borderColor: c.border }}>
        <View>
          <View style={{ flexDirection: 'row', backgroundColor: c.surface }}>
            {head.map((h, i) => (
              <Cell key={i} v={h} w={widths[i]} bold />
            ))}
          </View>
          {body.map((r, ri) => (
            <View key={ri} style={{ flexDirection: 'row', borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.border }}>
              {Array.from({ length: cols }, (_, i) => (
                <Cell key={i} v={r[i] ?? ''} w={widths[i]} />
              ))}
            </View>
          ))}
        </View>
      </ScrollView>
      <Txt variant="caption" muted style={{ marginTop: 6 }}>
        {body.length >= 20 ? 'First 20 rows' : `${body.length} row${body.length === 1 ? '' : 's'}`}
      </Txt>
    </View>
  );
}

function Cell({ v, w, bold }: any) {
  const { c } = useTheme();
  return (
    <View style={{ width: w, paddingHorizontal: 8, paddingVertical: 6 }}>
      <Txt variant="caption" weight={bold ? 'semibold' : 'regular'} color={bold ? c.text : c.textSoft} numberOfLines={2}>
        {v}
      </Txt>
    </View>
  );
}

/** Small CSV parser (quotes, escaped quotes, commas/newlines inside quotes). */
export function parseCsv(text: string, maxRows = Infinity): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let q = false;
  for (let i = 0; i < text.length && rows.length < maxRows; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') q = false;
      else cell += ch;
    } else if (ch === '"') q = true;
    else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else cell += ch;
  }
  if ((cell || row.length) && rows.length < maxRows) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

const styles = StyleSheet.create({
  imageBox: { borderWidth: StyleSheet.hairlineWidth, borderRadius: RADIUS.md, overflow: 'hidden', alignSelf: 'flex-start' },
  zoomHint: { position: 'absolute', right: 8, bottom: 8, width: 28, height: 28, borderRadius: 14, borderWidth: StyleSheet.hairlineWidth, alignItems: 'center', justifyContent: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, borderWidth: StyleSheet.hairlineWidth, borderRadius: RADIUS.md, padding: 12 },
  doc: { borderWidth: StyleSheet.hairlineWidth, borderRadius: RADIUS.md, padding: 12 },
});
