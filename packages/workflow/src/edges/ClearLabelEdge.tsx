import { BaseEdge, getBezierPath, type BezierEdgeProps } from "@xyflow/react";
import { pointOnCurve, type FlowEdgeData } from "../lib/flow";

// xyflow's own bezier edge with its label moved along the curve, for when the
// middle is behind a node (lib/flow.ts clearLabels): the built-in takes no
// place for a label.

export function ClearLabelEdge(props: BezierEdgeProps & { data?: FlowEdgeData }) {
  const { sourceX, sourceY, sourcePosition, targetX, targetY, targetPosition } = props;
  const ends = { sourceX, sourceY, sourcePosition, targetX, targetY, targetPosition };
  const [path] = getBezierPath(ends);
  const at = pointOnCurve(ends, props.data?.labelAt ?? 0.5);
  return (
    <BaseEdge
      id={props.id}
      path={path}
      labelX={at.x}
      labelY={at.y}
      label={props.label}
      labelStyle={props.labelStyle}
      labelShowBg={props.labelShowBg}
      labelBgStyle={props.labelBgStyle}
      labelBgPadding={props.labelBgPadding}
      labelBgBorderRadius={props.labelBgBorderRadius}
      style={props.style}
      markerStart={props.markerStart}
      markerEnd={props.markerEnd}
      interactionWidth={props.interactionWidth}
    />
  );
}
