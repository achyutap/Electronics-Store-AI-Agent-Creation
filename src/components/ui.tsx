import { forwardRef, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router } from '../navigation/router';
import { Feather } from './Icon';
import { useTheme } from '../context/ThemeContext';
import { RADIUS, WEIGHTS } from '../theme/palettes';
import { STATUS_LABEL } from '../lib/api';

/** Hook for press feedback (kept as a single place to add haptics later). */
export const tap = () => {};

// ───────── Typography ─────────
const VARIANTS = {
  display: { fontSize: 32, lineHeight: 36, letterSpacing: -1.1, weight: 'bold' },
  h1: { fontSize: 26, lineHeight: 31, letterSpacing: -0.8, weight: 'bold' },
  h2: { fontSize: 20, lineHeight: 25, letterSpacing: -0.4, weight: 'semibold' },
  h3: { fontSize: 16, lineHeight: 21, letterSpacing: -0.2, weight: 'semibold' },
  body: { fontSize: 15, lineHeight: 22, weight: 'regular' },
  small: { fontSize: 13, lineHeight: 18, weight: 'regular' },
  caption: { fontSize: 12, lineHeight: 16, weight: 'medium' },
  overline: { fontSize: 11, lineHeight: 14, letterSpacing: 1.2, weight: 'semibold', upper: true },
};

export function Txt({ variant = 'body', weight, color, muted, center, style, children, ...rest }: any) {
  const { c } = useTheme();
  const v = VARIANTS[variant];
  return (
    <Text
      {...rest}
      style={[
        {
          fontWeight: WEIGHTS[weight || v.weight],
          fontSize: v.fontSize,
          lineHeight: v.lineHeight,
          letterSpacing: v.letterSpacing || 0,
          color: color || (muted ? c.muted : c.text),
          textTransform: v.upper ? 'uppercase' : 'none',
          textAlign: center ? 'center' : undefined,
        },
        style,
      ]}
    >
      {children}
    </Text>
  );
}

// ───────── Layout ─────────
export function Screen({ children, edges = ['top'], style, padded }: any) {
  const { c } = useTheme();
  return (
    <SafeAreaView edges={edges} style={[{ flex: 1, backgroundColor: c.bg }, padded && { paddingHorizontal: 20 }, style]}>
      {children}
    </SafeAreaView>
  );
}

/** Simple top bar with back button, title and optional right slot. */
export function TopBar({ title, subtitle, right, back = true, onBack }: any) {
  return (
    <View style={styles.topbar}>
      {back ? (
        <IconButton icon="arrow-left" onPress={onBack || (() => (router.canGoBack() ? router.back() : router.replace('/')))} />
      ) : (
        <View style={{ width: 4 }} />
      )}
      <View style={{ flex: 1, paddingHorizontal: 8 }}>
        {!!title && (
          <Txt variant="h3" numberOfLines={1}>
            {title}
          </Txt>
        )}
        {!!subtitle && (
          <Txt variant="caption" muted numberOfLines={1}>
            {subtitle}
          </Txt>
        )}
      </View>
      {right || <View style={{ width: 40 }} />}
    </View>
  );
}

export function PageTitle({ overline, title, right, style }: any) {
  return (
    <View style={[{ flexDirection: 'row', alignItems: 'flex-end', paddingHorizontal: 20, paddingTop: 12, paddingBottom: 16 }, style]}>
      <View style={{ flex: 1 }}>
        {!!overline && (
          <Txt variant="overline" muted style={{ marginBottom: 6 }}>
            {overline}
          </Txt>
        )}
        <Txt variant="h1">{title}</Txt>
      </View>
      {right}
    </View>
  );
}

export function SectionHeader({ title, action, onAction, style }: any) {
  const { c } = useTheme();
  return (
    <View style={[styles.sectionHeader, style]}>
      <Txt variant="h3">{title}</Txt>
      {!!action && (
        <Pressable onPress={onAction} hitSlop={10} style={{ flexDirection: 'row', alignItems: 'center', gap: 2 }}>
          <Txt variant="small" weight="medium" color={c.muted}>
            {action}
          </Txt>
          <Feather name="chevron-right" size={16} color={c.muted} />
        </Pressable>
      )}
    </View>
  );
}

export function Card({ children, style, onPress, padded = true }: any) {
  const { c } = useTheme();
  const base = [
    { backgroundColor: c.card, borderColor: c.border, borderWidth: StyleSheet.hairlineWidth, borderRadius: RADIUS.lg },
    padded && { padding: 16 },
    style,
  ];
  if (!onPress) return <View style={base}>{children}</View>;
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [base, pressed && { opacity: 0.85 }]}>
      {children}
    </Pressable>
  );
}

export function Divider({ style, inset = 0 }: any) {
  const { c } = useTheme();
  return <View style={[{ height: StyleSheet.hairlineWidth, backgroundColor: c.border, marginLeft: inset }, style]} />;
}

export const Gap = ({ h = 12, w }: any) => <View style={{ height: w ? undefined : h, width: w }} />;

// ───────── Controls ─────────
export function Button({ title, onPress, variant = 'primary', icon, iconRight, loading, disabled, size = 'lg', style, full = true }: any) {
  const { c } = useTheme();
  const palette = {
    primary: { bg: c.primary, fg: c.onPrimary, border: c.primary },
    secondary: { bg: c.surface, fg: c.text, border: c.surface },
    outline: { bg: 'transparent', fg: c.text, border: c.border },
    ghost: { bg: 'transparent', fg: c.text, border: 'transparent' },
    danger: { bg: 'transparent', fg: c.danger, border: c.border },
    accent: { bg: c.accent, fg: c.onPrimary, border: c.accent },
  }[variant];
  const h = size === 'sm' ? 38 : size === 'md' ? 46 : 54;
  const isDisabled = disabled || loading;
  return (
    <Pressable
      onPress={() => {
        tap();
        onPress?.();
      }}
      disabled={isDisabled}
      style={({ pressed }) => [
        {
          height: h,
          borderRadius: size === 'sm' ? RADIUS.md : RADIUS.lg,
          backgroundColor: palette.bg,
          borderColor: palette.border,
          borderWidth: 1,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'center',
          paddingHorizontal: size === 'sm' ? 14 : 20,
          gap: 8,
          alignSelf: full ? 'stretch' : 'flex-start',
          opacity: isDisabled ? 0.5 : pressed ? 0.85 : 1,
          transform: [{ scale: pressed ? 0.985 : 1 }],
        },
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={palette.fg} />
      ) : (
        <>
          {icon && <Feather name={icon} size={size === 'sm' ? 15 : 18} color={palette.fg} />}
          <Txt variant={size === 'sm' ? 'small' : 'body'} weight="semibold" color={palette.fg}>
            {title}
          </Txt>
          {iconRight && <Feather name={iconRight} size={size === 'sm' ? 15 : 18} color={palette.fg} />}
        </>
      )}
    </Pressable>
  );
}

export function IconButton({ icon, onPress, size = 40, badge, filled, color, style, iconSize = 20 }: any) {
  const { c } = useTheme();
  return (
    <Pressable
      onPress={() => {
        tap();
        onPress?.();
      }}
      hitSlop={6}
      style={({ pressed }) => [
        {
          width: size,
          height: size,
          borderRadius: size / 2,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: filled ? c.surface : 'transparent',
          opacity: pressed ? 0.6 : 1,
        },
        style,
      ]}
    >
      <Feather name={icon} size={iconSize} color={color || c.text} />
      {!!badge && (
        <View style={[styles.badgeDot, { backgroundColor: c.accent, borderColor: c.bg }]}>
          <Txt variant="caption" weight="bold" color={c.onPrimary} style={{ fontSize: 10, lineHeight: 12 }}>
            {badge > 9 ? '9+' : badge}
          </Txt>
        </View>
      )}
    </Pressable>
  );
}

export const Input = forwardRef(function InputField(
  { label, error, icon, secure, hint, style, multiline, right, minHeight, ...rest }: any,
  ref: any
) {
  const { c } = useTheme();
  const [focused, setFocused] = useState(false);
  const [hidden, setHidden] = useState(true);
  return (
    <View style={[{ marginBottom: 14 }, style]}>
      {!!label && (
        <Txt variant="caption" color={c.textSoft} style={{ marginBottom: 6 }}>
          {label}
        </Txt>
      )}
      <View
        style={{
          flexDirection: 'row',
          alignItems: multiline ? 'flex-start' : 'center',
          minHeight: minHeight ?? (multiline ? 96 : 52),
          borderRadius: RADIUS.md,
          borderWidth: 1,
          borderColor: error ? c.danger : focused ? c.text : c.border,
          backgroundColor: c.card,
          paddingHorizontal: 14,
          gap: 10,
        }}
      >
        {icon && <Feather name={icon} size={18} color={c.muted} style={multiline && { marginTop: 15 }} />}
        <TextInput
          ref={ref}
          placeholderTextColor={c.muted}
          secureTextEntry={secure && hidden}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          multiline={multiline}
          style={[
            {
              flex: 1,
              color: c.text,
              fontSize: 15,
              paddingVertical: multiline ? 14 : 0,
              height: multiline ? undefined : 50,
              textAlignVertical: multiline ? 'top' : 'center',
            },
          ]}
          {...rest}
        />
        {secure && (
          <Pressable onPress={() => setHidden(!hidden)} hitSlop={10}>
            <Feather name={hidden ? 'eye' : 'eye-off'} size={18} color={c.muted} />
          </Pressable>
        )}
        {right}
      </View>
      {!!(error || hint) && (
        <Txt variant="caption" color={error ? c.danger : c.muted} style={{ marginTop: 6 }}>
          {error || hint}
        </Txt>
      )}
    </View>
  );
});

export function Chip({ label, active, onPress, icon, style }: any) {
  const { c } = useTheme();
  return (
    <Pressable
      onPress={() => {
        tap();
        onPress?.();
      }}
      style={({ pressed }) => [
        {
          flexDirection: 'row',
          alignItems: 'center',
          gap: 6,
          height: 36,
          paddingHorizontal: 14,
          borderRadius: RADIUS.pill,
          borderWidth: 1,
          borderColor: active ? c.text : c.border,
          backgroundColor: active ? c.text : c.card,
          opacity: pressed ? 0.8 : 1,
        },
        style,
      ]}
    >
      {icon && <Feather name={icon} size={14} color={active ? c.bg : c.textSoft} />}
      <Txt variant="small" weight="medium" color={active ? c.bg : c.textSoft}>
        {label}
      </Txt>
    </Pressable>
  );
}

/** Segmented control: options = [{key,label}] */
export function Segmented({ options, value, onChange, style }: any) {
  const { c } = useTheme();
  return (
    <View style={[{ flexDirection: 'row', backgroundColor: c.surface, borderRadius: RADIUS.md, padding: 4 }, style]}>
      {options.map((o) => {
        const on = o.key === value;
        return (
          <Pressable
            key={o.key}
            onPress={() => {
              tap();
              onChange(o.key);
            }}
            style={{
              flex: 1,
              height: 36,
              borderRadius: RADIUS.sm + 2,
              alignItems: 'center',
              justifyContent: 'center',
              flexDirection: 'row',
              gap: 6,
              backgroundColor: on ? c.card : 'transparent',
              ...(on && {
                shadowColor: '#000',
                shadowOpacity: 0.08,
                shadowRadius: 6,
                shadowOffset: { width: 0, height: 2 },
                elevation: 1,
              }),
            }}
          >
            {o.icon && <Feather name={o.icon} size={14} color={on ? c.text : c.muted} />}
            <Txt variant="small" weight={on ? 'semibold' : 'medium'} color={on ? c.text : c.muted}>
              {o.label}
            </Txt>
          </Pressable>
        );
      })}
    </View>
  );
}

export function Stepper({ value, onChange, min = 1, max = 10, small }: any) {
  const { c } = useTheme();
  const s = small ? 30 : 36;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderColor: c.border, borderRadius: RADIUS.pill }}>
      <IconButton icon="minus" size={s} iconSize={14} onPress={() => onChange(Math.max(min - 1, value - 1))} />
      <Txt weight="semibold" style={{ minWidth: 22, textAlign: 'center' }}>
        {value}
      </Txt>
      <IconButton
        icon="plus"
        size={s}
        iconSize={14}
        color={value >= max ? c.border : c.text}
        onPress={() => value < max && onChange(value + 1)}
      />
    </View>
  );
}

export function Stars({ value = 0, size = 12, onChange, gap = 2 }: any) {
  const { c } = useTheme();
  return (
    <View style={{ flexDirection: 'row', gap }}>
      {[1, 2, 3, 4, 5].map((i) => {
        const filled = value >= i - 0.25;
        const star = (
          <Txt
            key={i}
            style={{ fontSize: size, lineHeight: size + 4, color: filled ? c.text : c.border }}
          >
            ★
          </Txt>
        );
        return onChange ? (
          <Pressable key={i} onPress={() => { tap(); onChange(i); }} hitSlop={6}>
            {star}
          </Pressable>
        ) : (
          star
        );
      })}
    </View>
  );
}

export function StatusBadge({ status }: any) {
  const { c } = useTheme();
  const map = {
    placed: { fg: c.info, icon: 'clock' },
    confirmed: { fg: c.info, icon: 'check' },
    packed: { fg: c.warning, icon: 'package' },
    shipped: { fg: c.warning, icon: 'truck' },
    delivered: { fg: c.success, icon: 'check-circle' },
    cancelled: { fg: c.danger, icon: 'x-circle' },
  }[status] || { fg: c.muted, icon: 'circle' };
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 5,
        paddingHorizontal: 9,
        height: 24,
        borderRadius: RADIUS.pill,
        borderWidth: 1,
        borderColor: c.border,
        alignSelf: 'flex-start',
      }}
    >
      <Feather name={map.icon} size={11} color={map.fg} />
      <Txt variant="caption" color={c.textSoft}>
        {STATUS_LABEL[status] || status}
      </Txt>
    </View>
  );
}

export function Tag({ label, tone = 'neutral' }: any) {
  const { c } = useTheme();
  const fg = { neutral: c.textSoft, success: c.success, danger: c.danger, warning: c.warning, accent: c.accent }[tone];
  return (
    <View style={{ paddingHorizontal: 8, height: 22, borderRadius: 6, backgroundColor: c.surface, justifyContent: 'center', alignSelf: 'flex-start' }}>
      <Txt variant="caption" color={fg} style={{ fontSize: 11 }}>
        {label}
      </Txt>
    </View>
  );
}

export function EmptyState({ icon = 'inbox', title, message, action, onAction }: any) {
  const { c } = useTheme();
  return (
    <View style={{ alignItems: 'center', paddingHorizontal: 32, paddingVertical: 56 }}>
      <View style={{ width: 72, height: 72, borderRadius: 36, backgroundColor: c.surface, alignItems: 'center', justifyContent: 'center', marginBottom: 18 }}>
        <Feather name={icon} size={28} color={c.textSoft} />
      </View>
      <Txt variant="h2" center>
        {title}
      </Txt>
      {!!message && (
        <Txt muted center style={{ marginTop: 8, maxWidth: 300 }}>
          {message}
        </Txt>
      )}
      {!!action && (
        <Button title={action} onPress={onAction} full={false} size="md" style={{ marginTop: 22 }} />
      )}
    </View>
  );
}

export function Loader({ label }: any) {
  const { c } = useTheme();
  return (
    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: c.bg, gap: 12 }}>
      <ActivityIndicator color={c.text} />
      {!!label && (
        <Txt variant="small" muted>
          {label}
        </Txt>
      )}
    </View>
  );
}

export function ListRow({ icon, label, value, onPress, danger, right, last }: any) {
  const { c } = useTheme();
  return (
    <Pressable
      onPress={onPress && (() => { tap(); onPress(); })}
      style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', paddingVertical: 15, gap: 14 }, pressed && onPress && { opacity: 0.6 }, !last && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: c.border }]}
    >
      {icon && <Feather name={icon} size={18} color={danger ? c.danger : c.textSoft} />}
      <Txt weight="medium" color={danger ? c.danger : c.text} style={{ flex: 1 }}>
        {label}
      </Txt>
      {!!value && (
        <Txt variant="small" muted>
          {value}
        </Txt>
      )}
      {right || (onPress && !danger && <Feather name="chevron-right" size={18} color={c.muted} />)}
    </Pressable>
  );
}

export function Avatar({ name = '', size = 44 }: any) {
  const { c } = useTheme();
  const letters = name
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0].toUpperCase())
    .join('');
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: c.text, alignItems: 'center', justifyContent: 'center' }}>
      <Txt weight="semibold" color={c.bg} style={{ fontSize: size * 0.36, lineHeight: size * 0.44 }}>
        {letters || '?'}
      </Txt>
    </View>
  );
}

const styles = StyleSheet.create({
  topbar: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 8, height: 56 },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    marginBottom: 12,
  },
  badgeDot: {
    position: 'absolute',
    top: 2,
    right: 0,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    paddingHorizontal: 4,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
  },
});
