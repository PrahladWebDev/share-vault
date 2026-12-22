import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import Modal from '../ui/Modal';
import Field from '../ui/Field';
import Select from '../ui/Select';
import Spinner from '../ui/Spinner';
import { filesAPI } from '../../api/files';
import { getErrorMessage } from '../../utils/formatters';

const EditFileDialog = ({ file, folders, onClose }) => {
  const [name, setName] = useState(file.originalName);
  const [folder, setFolder] = useState(file.folder || '');
  const [tags, setTags] = useState((file.tags || []).join(', '));
  const qc = useQueryClient();

  const mutation = useMutation({
    mutationFn: () =>
      filesAPI.updateFile(file._id, { originalName: name, folder: folder || null, tags: tags.split(',') }),
    onSuccess: () => {
      toast.success('File updated');
      qc.invalidateQueries({ queryKey: ['my-files'] });
      qc.invalidateQueries({ queryKey: ['folders'] });
      onClose();
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  return (
    <Modal isOpen onClose={onClose} title="Edit File" size="sm">
      <form onSubmit={(e) => { e.preventDefault(); mutation.mutate(); }} className="space-y-4">
        <Field label="Name" required maxLength={255} value={name} onChange={(e) => setName(e.target.value)} />
        <Select label="Folder" value={folder} onChange={(e) => setFolder(e.target.value)}>
          <option value="">No folder</option>
          {folders.map((f) => <option key={f._id} value={f._id}>{f.name}</option>)}
        </Select>
        <Field label="Tags" placeholder="work, invoice" hint="Separate tags with commas" value={tags} onChange={(e) => setTags(e.target.value)} />
        <button type="submit" disabled={mutation.isPending} className="btn-primary w-full">
          {mutation.isPending ? <Spinner size="sm" /> : 'Save'}
        </button>
      </form>
    </Modal>
  );
};

export default EditFileDialog;
