import { BaseEdge, EdgeText, getSmoothStepPath, type SmoothStepEdgeProps } from "@xyflow/react";
import { sideLoopLabel, type FlowEdgeData } from "../lib/flow";
import { LABEL_HEIGHT } from "../lib/routes";

// A return down the side of a column: xyflow's own smoothstep edge, except for
// where its label stands. The built-in puts it in the middle of the long run,
// where the labels of two returns meet at one height; here each is written out
// to the right at the height its edge leaves (lib/flow.ts sideLoopLabel).

export function SideLoopEdge(props: SmoothStepEdgeProps & { data?: FlowEdgeData }) {
  const { id, sourceX, sourceY, sourcePosition, targetX, targetY, targetPosition } = props;
  const offset = props.pathOptions?.offset;
  const [path] = getSmoothStepPath({ sourceX, sourceY, sourcePosition, targetX, targetY, targetPosition, offset });
  const at = sideLoopLabel({ sourceX, sourceY, targetX, targetY, offset, row: props.data?.labelRow });
  return (
    <>
      <BaseEdge
        id={id}
        path={path}
        style={props.style}
        markerStart={props.markerStart}
        markerEnd={props.markerEnd}
        interactionWidth={props.interactionWidth}
      />
      {props.label && (
        // The transform replaces EdgeText's own, which centres the text on its
        // point: the start of the text is what has a fixed place here.
        <EdgeText
          x={at.x}
          y={at.y}
          transform={`translate(${at.x} ${at.y - LABEL_HEIGHT / 2})`}
          label={props.label}
          labelStyle={props.labelStyle}
          labelShowBg={props.labelShowBg}
          labelBgStyle={props.labelBgStyle}
          labelBgPadding={props.labelBgPadding}
          labelBgBorderRadius={props.labelBgBorderRadius}
        />
      )}
    </>
  );
}
