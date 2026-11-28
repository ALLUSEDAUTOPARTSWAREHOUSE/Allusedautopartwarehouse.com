import { Html, Head, Preview, Body, Container, Heading, Text, Link } from 'react-email'

export interface ShipmentUpdateEmailProps {
  customerName: string; orderNumber: string; carrier: string; trackingNumber: string;
  statusLabel: string; customerNote: string; recordedAt: string; orderUrl: string | null; trackingUrl: string | null
}

/** Every displayed value is frozen with the saved event. No delivery estimate,
 * current timestamp, payment assertion or carrier scan is generated. */
export default function ShipmentUpdateEmail(props: ShipmentUpdateEmailProps) {
  return <Html lang="en"><Head /><Preview>Tracking update for {props.orderNumber}</Preview><Body style={{ backgroundColor: '#f4f4f5', fontFamily: 'Arial, sans-serif' }}><Container style={{ backgroundColor: '#ffffff', padding: '28px', maxWidth: '600px' }}>
    <Text style={{ color: '#b45309', fontWeight: 700 }}>ALL USED AUTO PARTS WAREHOUSE</Text><Heading as="h1">Order {props.orderNumber}: shipment update</Heading>
    <Text>Hello {props.customerName || 'there'},</Text><Text>Our team recorded the following shipment information for your order.</Text>
    <Text><strong>Carrier:</strong> {props.carrier}<br /><strong>Tracking number:</strong> {props.trackingNumber}<br /><strong>Recorded update:</strong> {props.statusLabel}<br /><strong>Recorded at:</strong> {props.recordedAt}</Text>
    {props.customerNote && <Text style={{ whiteSpace: 'pre-wrap' }}>{props.customerNote}</Text>}
    <Text>This is a manual update from the AUAPW team. It is not a live carrier scan or independent confirmation of delivery.</Text>
    {props.trackingUrl && <Text><Link href={props.trackingUrl}>Check the carrier’s tracking page</Link></Text>}
    {props.orderUrl ? <Text><Link href={props.orderUrl}>View your order and shipment timeline</Link></Text> : <Text>For order help, contact AUAPW support with the order number above.</Text>}
  </Container></Body></Html>
}
