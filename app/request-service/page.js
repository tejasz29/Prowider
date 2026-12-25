import EnquiryForm from './form';

export const metadata = { title: 'Request a service' };

export default function RequestService() {
  return <section className="request-layout" aria-labelledby="request-heading">
    <div className="request-intro">
      <div className="intro-copy">
        <span className="eyebrow">Customer enquiries</span>
        <h1 id="request-heading">Request<br />a service.</h1>
        <p>Tell us what you need and we’ll route your enquiry to eligible providers.</p>
      </div>
      <div className="intro-caption">
        <span className="caption-mark" aria-hidden="true">↗</span>
        <div><strong>One enquiry, three providers</strong><p>Routed when eligible providers have capacity.</p></div>
      </div>
    </div>
    <EnquiryForm />
  </section>;
}
