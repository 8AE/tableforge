import React from 'react';

export function ImagePickerGrid({ images, title, onPick }) {
  return <div className="asset-picker-grid">
    {images.map((asset) => (
      <button type="button" key={asset.id} title={title(asset)} onClick={() => onPick(asset)}>
        <img decoding="async" loading="lazy" src={asset.thumbnail || asset.path} alt=""
          onError={(event) => { if (event.currentTarget.getAttribute('src') !== asset.path) event.currentTarget.src = asset.path; }} />
        <span>{asset.name}</span>
      </button>
    ))}
  </div>;
}
