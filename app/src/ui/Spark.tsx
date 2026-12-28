// Tiny 24-hour sparkline. Gaps (no datapoint) break the line instead of pretending zero, and a day of
// zeros draws nothing: its figure says it.
interface Props {
  values: (number | null)[];
  width: number;
  height: number;
  tone?: "ink" | "alarm";
  label?: string;
}

export function Spark({ values, width, height, tone = "ink", label }: Props) {
  const nums = values.filter((v): v is number => v !== null);
  const max = Math.max(...nums);
  if (nums.length < 2 || max <= 0) return <span aria-hidden />;
  const min = Math.min(0, ...nums);
  const span = max - min || 1;
  const x = (i: number) => (i / (values.length - 1)) * width;
  const y = (v: number) => height - 1 - ((v - min) / span) * (height - 2);

  // Each stretch with data, as a line and as the area under it.
  const stretches: string[][] = [[]];
  values.forEach((v, i) => {
    if (v === null) return void (stretches[stretches.length - 1].length && stretches.push([]));
    stretches[stretches.length - 1].push(`${x(i).toFixed(1)} ${y(v).toFixed(1)}`);
  });
  const drawn = stretches.filter((s) => s.length > 0);
  const line = drawn.map((s) => `M${s.join("L")}`).join("");
  // One hour with data between two without is a point.
  const points = drawn.filter((s) => s.length === 1).map((s) => s[0].split(" "));
  const foot = (point: string) => `${point.split(" ")[0]} ${height}`;
  const area = drawn.map((s) => `M${foot(s[0])}L${s.join("L")}L${foot(s[s.length - 1])}z`).join("");
  return (
    <svg className={`spark spark--${tone}`} width={width} height={height} viewBox={`0 0 ${width} ${height}`} role={label ? "img" : undefined} aria-label={label} aria-hidden={label ? undefined : true}>
      <path className="spark__area" d={area} />
      <path className="spark__line" d={line} />
      {points.map(([cx, cy]) => (
        <circle key={cx} className="spark__point" cx={cx} cy={cy} r={1.7} />
      ))}
    </svg>
  );
}
