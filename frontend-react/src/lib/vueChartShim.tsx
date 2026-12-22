/* vue-chartjs shim for transpiled SFC charts, backed by react-chartjs-2. */
import { forwardRef, useImperativeHandle, useRef } from 'react'
import { Line as ReactLine, Bar as ReactBar, Doughnut as ReactDoughnut } from 'react-chartjs-2'

type AnyProps = { data: any; options?: any; className?: string; style?: any; id?: string }

function wrap(Component: any) {
  return forwardRef<any, AnyProps>(function VueChartShim(props, ref) {
    const chartRef = useRef<any>(null)
    useImperativeHandle(ref, () => ({
      get chart() { return chartRef.current },
      get canvas() { return chartRef.current?.canvas },
      update() { chartRef.current?.update?.() },
      resize() { chartRef.current?.resize?.() },
      destroy() { chartRef.current?.destroy?.() },
    }), [])
    const { data, options, className, style, id } = props
    return <Component ref={chartRef} data={data} options={options} className={className} style={style} id={id} />
  })
}

export const Line = wrap(ReactLine)
export const Bar = wrap(ReactBar)
export const Doughnut = wrap(ReactDoughnut)
