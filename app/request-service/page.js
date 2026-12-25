import EnquiryForm from './form';

export const metadata = { title: 'Request a service' };

export default function RequestService() {
  return <section className="request-layout">
    <div className="request-intro">
      <span className="eyebrow">Service enquiries</span>
      <h1>Request a service</h1>
      <p>Tell us what you need. We’ll route your enquiry to eligible providers.</p>
      <div className="demo-note">This is an evaluation demo. Use fictional contact details.</div>
    </div>
    <EnquiryForm />
  </section>;
}
