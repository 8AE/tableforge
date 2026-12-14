import React from 'react';

export function HandoutCard({ handout, images = [] }) {
  const image = images.find(({ id }) => id === handout.assetId);
  // A failed download keeps the board covered and leaves the caption readable.
  return <div className="tv-handout">
    <div className="handout-art">
      {image && <img key={image.path} src={image.path} alt="" onError={({ currentTarget }) => { currentTarget.hidden = true; }} />}
    </div>
    {handout.caption.trim() && <div className="handout-caption"><p>{handout.caption}</p></div>}
  </div>;
}
